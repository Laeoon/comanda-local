import type { Dispatch, SetStateAction } from 'react';
import type { ModifiedOrderSelection } from '../components/ItemModifierSheet';
import {
  computeItemsStockDeltas,
  getEffectiveProductAvailability,
} from '../data/inventory.ts';
import {
  adjustProductsStockTx,
  adjustStockItemsTx,
  deleteOpenTabDoc,
  mutateOpenTabItemsTx,
  saveStationAlertDoc,
  saveWasteLogDoc,
  upsertOpenTabDoc,
} from '../firebase/db.ts';
import {
  applyToboDeliveryRound,
  computeOptionPriceDeltaUsd,
  TOBO_12_BEER_IDS,
} from '../data/options.ts';
import type {
  AppSettings,
  AppState,
  NavTab,
  OpenTab,
  OrderKind,
  PrepStatus,
  Product,
  StationAlert,
  StockItem,
  TabItem,
  TabServiceType,
  ToboRoundBeer,
  WasteLog,
} from '../types.ts';
import {
  generateId,
  getBusinessDayKey,
  normalizeText,
  round2,
} from '../utils/format.ts';
import {
  buildTabItemNoteSummary,
  matchesTabItemKey,
  splitTabItemsByLineKey,
} from '../utils/tabSplit.ts';
import type { AppPermissions, ShowToastFn } from './actionTypes.ts';

function hasItemModifiers(item: TabItem): boolean {
  return Boolean(
    item.isTobo ||
      (item.selectedOptions && item.selectedOptions.length > 0) ||
      item.mixerLabel ||
      (item.removed && item.removed.length > 0) ||
      (item.extras && item.extras.length > 0) ||
      item.note,
  );
}

interface UseTabActionsParams {
  useCloud: boolean;
  permissions: AppPermissions;
  actorUid: string;
  actorName: string;
  settings: AppSettings;
  products: Product[];
  stockItems?: StockItem[];
  openTabs: OpenTab[];
  selectedTabId: string | null;
  localState: AppState;
  setLocalState: Dispatch<SetStateAction<AppState>>;
  setLocalStockItems?: Dispatch<SetStateAction<StockItem[]>>;
  setLocalWasteLogs: Dispatch<SetStateAction<WasteLog[]>>;
  setLocalStationAlerts?: Dispatch<SetStateAction<StationAlert[]>>;
  setSelectedTabId: Dispatch<SetStateAction<string | null>>;
  setActiveNav: Dispatch<SetStateAction<NavTab>>;
  showToast: ShowToastFn;
}

export function useTabActions({
  useCloud,
  permissions,
  actorUid,
  actorName,
  settings,
  products,
  stockItems = [],
  openTabs,
  selectedTabId,
  localState,
  setLocalState,
  setLocalStockItems,
  setLocalWasteLogs,
  setLocalStationAlerts,
  setSelectedTabId,
  setActiveNav,
  showToast,
}: UseTabActionsParams) {
  const applyStockDeltas = (
    items: readonly TabItem[],
    direction: -1 | 1,
    usageByProduct?: Map<string, number>,
  ) => {
    const deltas = computeItemsStockDeltas(items, stockItems);
    const productPayload: Array<{ productId: string; delta: number; usageIncrement?: number }> = [];
    const seenProds = new Set<string>();
    for (const [productId, qty] of deltas.productDeltas.entries()) {
      const prod = products.find((p) => p.id === productId);
      const canAdjustProd =
        !prod ||
        permissions.isAdmin ||
        permissions.canCharge ||
        permissions.canMesero ||
        (permissions.canCocinero && prod.station === 'cocina') ||
        (permissions.canBartender && prod.station !== 'cocina');
      if (!canAdjustProd) continue;
      seenProds.add(productId);
      productPayload.push({
        productId,
        delta: round2(direction * qty),
        usageIncrement: direction === -1 ? usageByProduct?.get(productId) : undefined,
      });
    }
    if (direction === -1 && usageByProduct) {
      for (const [productId, inc] of usageByProduct.entries()) {
        if (!seenProds.has(productId)) {
          productPayload.push({ productId, delta: 0, usageIncrement: inc });
        }
      }
    }
    const stockPayload = Array.from(deltas.stockItemDeltas.entries()).map(([stockItemId, qty]) => ({
      stockItemId,
      delta: round2(direction * qty),
    }));

    if (useCloud) {
      if (productPayload.length > 0) {
        void adjustProductsStockTx(productPayload).catch(() => undefined);
      }
      if (stockPayload.length > 0) {
        void adjustStockItemsTx(stockPayload).catch(() => undefined);
      }
    } else {
      if (productPayload.length > 0) {
        setLocalState((prev) => ({
          ...prev,
          products: prev.products.map((p) => {
            const pDelta = deltas.productDeltas.get(p.id);
            const usageInc = direction === -1 ? (usageByProduct?.get(p.id) ?? 0) : 0;
            if (!pDelta && !usageInc) return p;
            return {
              ...p,
              stock: pDelta ? Math.max(0, round2(p.stock + direction * pDelta)) : p.stock,
              usageCount: usageInc ? p.usageCount + usageInc : p.usageCount,
            };
          }),
        }));
      }
      if (stockPayload.length > 0 && setLocalStockItems) {
        setLocalStockItems((prev) =>
          prev.map((s) => {
            const sDelta = deltas.stockItemDeltas.get(s.id);
            if (!sDelta) return s;
            return {
              ...s,
              stock: Math.max(0, round2(s.stock + direction * sDelta)),
              updatedAt: new Date().toISOString(),
            };
          }),
        );
      }
    }
  };

  // --- Tabs / Comandas ---
  const handleSelectTab = (tabId: string) => {
    setSelectedTabId(tabId);
    if (!useCloud) {
      setLocalState((prev) => ({ ...prev, activeTabId: tabId }));
    }
  };

  const handleCreateTab = (name: string, options?: { kind?: OrderKind }) => {
    const now = new Date().toISOString();
    const normalized = normalizeText(name);
    const isDetallado = normalized.startsWith('detallado');
    const resolvedKind: OrderKind | undefined =
      options?.kind === 'interno'
        ? 'interno'
        : options?.kind === 'detallado' || isDetallado
          ? 'detallado'
          : undefined;
    const serviceType: TabServiceType = normalized.includes('llevar')
      ? 'llevar'
      : normalized.includes('delivery')
        ? 'delivery'
        : 'local';
    const newTab: OpenTab = {
      id: generateId('tab'),
      nombre: name,
      ...(resolvedKind ? { kind: resolvedKind } : {}),
      serviceType,
      ...(serviceType === 'delivery'
        ? { deliveryFeeUsd: settings.defaultDeliveryFeeUsd ?? 2 }
        : {}),
      createdByUid: actorUid,
      createdByName: actorName,
      createdAt: now,
      updatedAt: now,
      items: [],
    };
    setSelectedTabId(newTab.id);
    if (useCloud) {
      void upsertOpenTabDoc(newTab).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: [...prev.openTabs, newTab],
        activeTabId: newTab.id,
      }));
    }
    showToast(
      resolvedKind === 'interno'
        ? `Cuenta interna "${name}" creada.`
        : `Cuenta "${name}" creada.`,
      'success',
    );
  };

  const handleRenameTab = (tabId: string, newName: string) => {
    const now = new Date().toISOString();
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const updated: OpenTab = { ...target, nombre: newName, updatedAt: now };
    if (useCloud) {
      void upsertOpenTabDoc(updated).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
    }
    showToast(`Cuenta renombrada a "${newName}".`, 'success');
  };

  const handleUpdateTabService = (
    tabId: string,
    serviceType: TabServiceType,
    deliveryFeeUsd?: number,
  ) => {
    const now = new Date().toISOString();
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const updated: OpenTab = {
      ...target,
      serviceType,
      deliveryFeeUsd:
        serviceType === 'delivery'
          ? round2(Math.max(0, deliveryFeeUsd ?? settings.defaultDeliveryFeeUsd ?? 2))
          : 0,
      updatedAt: now,
    };
    if (useCloud) {
      void upsertOpenTabDoc(updated).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
    }
  };

  const handleDeleteTab = (tabId: string) => {
    const deleted = openTabs.find((t) => t.id === tabId);
    if (!deleted) return;
    const deductedItems = deleted.items.filter((i) => i.stockDeducted);
    const nextActive = selectedTabId === tabId ? null : selectedTabId;
    setSelectedTabId(nextActive);

    if (useCloud) {
      void deleteOpenTabDoc(tabId)
        .then(() => {
          if (deductedItems.length > 0) {
            applyStockDeltas(deductedItems, 1);
          }
        })
        .catch(() => {
          showToast('No se pudo cancelar la cuenta.', 'danger');
        });
      showToast('Cuenta cancelada.', 'neutral', () => {
        const restoredTab: OpenTab = {
          ...deleted,
          createdByUid: actorUid,
          createdByName: actorName,
          updatedAt: new Date().toISOString(),
        };
        void upsertOpenTabDoc(restoredTab)
          .then(() => {
            if (deductedItems.length > 0) {
              applyStockDeltas(deductedItems, -1);
            }
            setSelectedTabId(deleted.id);
            showToast('Cuenta restaurada.', 'success');
          })
          .catch(() => {
            showToast('No se pudo restaurar la cuenta.', 'danger');
          });
      });
    } else {
      const prevOpenTabs = localState.openTabs;
      const prevActiveId = localState.activeTabId;
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.filter((t) => t.id !== tabId),
        activeTabId: nextActive,
      }));
      if (deductedItems.length > 0) {
        applyStockDeltas(deductedItems, 1);
      }
      showToast('Cuenta cancelada.', 'neutral', () => {
        setLocalState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          openTabs: prevOpenTabs,
          activeTabId: prevActiveId,
        }));
        if (deductedItems.length > 0) {
          applyStockDeltas(deductedItems, -1);
        }
        setSelectedTabId(prevActiveId);
        showToast('Cuenta restaurada.', 'success');
      });
    }
  };

  const handleAddProductToDraft = (product: Product) => {
    if (product.available === false) {
      showToast(`${product.nombre} no está disponible.`, 'warn');
      return;
    }
    const now = new Date().toISOString();
    const targetTab = selectedTabId ? (openTabs.find((t) => t.id === selectedTabId) ?? null) : null;

    if (!targetTab) {
      showToast('Selecciona o crea una cuenta primero.', 'warn');
      return;
    }

    const currentDraft = targetTab.draftItems ?? [];
    const existingDraft = currentDraft.find(
      (i) => i.productId === product.id && !hasItemModifiers(i),
    );
    const confirmedQty = targetTab.items
      .filter((i) => i.productId === product.id)
      .reduce((s, i) => s + i.cantidad, 0);
    const nextDraftQty = (existingDraft?.cantidad ?? 0) + 1;
    const exceeded = confirmedQty + nextDraftQty > product.stock;

    const nextDraft: TabItem[] = existingDraft
      ? currentDraft.map((i) =>
          i === existingDraft
            ? {
                ...i,
                nombre: product.nombre,
                precioUsd: product.precioUsd,
                cantidad: nextDraftQty,
              }
            : i,
        )
      : [
          ...currentDraft,
          {
            lineId: generateId('line'),
            productId: product.id,
            nombre: product.nombre,
            precioUsd: product.precioUsd,
            cantidad: 1,
            station: product.station,
            isQuickBeer: product.isQuickBeer,
          },
        ];

    const updatedTab: OpenTab = { ...targetTab, updatedAt: now, draftItems: nextDraft };

    if (useCloud) {
      void upsertOpenTabDoc(updatedTab).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === updatedTab.id ? updatedTab : t)),
        activeTabId: updatedTab.id,
      }));
    }

    if (exceeded) {
      showToast(`Supera stock (${product.stock} disp.)`, 'warn');
    }
  };

  const handleAddModifiedProductToDraft = (
    product: Product,
    selection: ModifiedOrderSelection,
  ) => {
    const now = new Date().toISOString();
    const targetTab = selectedTabId ? (openTabs.find((t) => t.id === selectedTabId) ?? null) : null;

    if (!targetTab) {
      showToast('Selecciona o crea una cuenta primero.', 'warn');
      return;
    }

    const extrasSum = selection.extras.reduce((s, e) => s + e.priceUsd, 0);
    const optionsDelta = computeOptionPriceDeltaUsd(selection.selectedOptions);
    const unitUsd = round2(product.precioUsd + extrasSum + optionsDelta);

    const newItem: TabItem = {
      lineId: generateId('line'),
      productId: product.id,
      nombre: product.nombre,
      precioUsd: unitUsd,
      cantidad: Math.max(1, selection.quantity),
      ...(selection.removed.length > 0 ? { removed: selection.removed } : {}),
      ...(selection.extras.length > 0 ? { extras: selection.extras } : {}),
      ...(selection.selectedOptions && selection.selectedOptions.length > 0
        ? { selectedOptions: selection.selectedOptions }
        : {}),
      ...(selection.mixer ? { mixerLabel: selection.mixer.label } : {}),
      ...(selection.mixer && selection.mixer.deductions.length > 0
        ? { mixerDeductions: selection.mixer.deductions }
        : {}),
      ...(selection.note ? { note: selection.note } : {}),
      station: product.station,
      isQuickBeer: product.isQuickBeer,
    };

    const updatedTab: OpenTab = {
      ...targetTab,
      updatedAt: now,
      draftItems: [...(targetTab.draftItems ?? []), newItem],
    };

    if (useCloud) {
      void upsertOpenTabDoc(updatedTab).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === updatedTab.id ? updatedTab : t)),
        activeTabId: updatedTab.id,
      }));
    }
  };

  const handleAddProductDirect = (product: Product) => {
    const avail = getEffectiveProductAvailability(product, stockItems);
    if (!avail.available) {
      showToast(
        avail.blockedByStockNames.length > 0
          ? `${product.nombre} agotado (${avail.blockedByStockNames[0]} OFF).`
          : `${product.nombre} no está disponible.`,
        'warn',
      );
      return;
    }
    const now = new Date().toISOString();
    const targetTab = selectedTabId ? (openTabs.find((t) => t.id === selectedTabId) ?? null) : null;

    if (!targetTab) {
      showToast('Selecciona o crea una cuenta primero.', 'warn');
      return;
    }

    const existingIdx = targetTab.items.findIndex(
      (i) =>
        i.productId === product.id &&
        !hasItemModifiers(i) &&
        (i.prepStatus === undefined || i.prepStatus === 'pending' || Boolean(product.isQuickBeer)),
    );

    const addedItem: TabItem = {
      lineId: generateId('line'),
      productId: product.id,
      nombre: product.nombre,
      precioUsd: product.precioUsd,
      cantidad: 1,
      station: product.station,
      isQuickBeer: product.isQuickBeer,
      prepStatus: 'pending',
      orderedAt: now,
      stockDeducted: true,
    };

    const usageBump = new Map([[product.id, 1]]);

    if (useCloud) {
      void mutateOpenTabItemsTx(
        targetTab.id,
        (currentItems) => {
          const liveIdx = currentItems.findIndex(
            (i) =>
              i.productId === product.id &&
              !hasItemModifiers(i) &&
              (i.prepStatus === undefined ||
                i.prepStatus === 'pending' ||
                Boolean(product.isQuickBeer)),
          );
          return liveIdx >= 0
            ? currentItems.map((i, idx) =>
                idx === liveIdx
                  ? {
                      ...i,
                      lineId: i.lineId ?? generateId('line'),
                      nombre: product.nombre,
                      precioUsd: product.precioUsd,
                      cantidad: i.cantidad + 1,
                      orderedAt: now,
                      stockDeducted: true,
                    }
                  : i,
              )
            : [...currentItems, addedItem];
        },
        now,
      ).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
      applyStockDeltas([addedItem], -1, usageBump);
    } else {
      const nextItems: TabItem[] =
        existingIdx >= 0
          ? targetTab.items.map((i, idx) =>
              idx === existingIdx
                ? {
                    ...i,
                    lineId: i.lineId ?? generateId('line'),
                    nombre: product.nombre,
                    precioUsd: product.precioUsd,
                    cantidad: i.cantidad + 1,
                    orderedAt: now,
                    stockDeducted: true,
                  }
                : i,
            )
          : [...targetTab.items, addedItem];
      const updatedTab: OpenTab = { ...targetTab, updatedAt: now, items: nextItems };
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === updatedTab.id ? updatedTab : t)),
        activeTabId: updatedTab.id,
      }));
      applyStockDeltas([addedItem], -1, usageBump);
    }

    if (product.stock <= 1) {
      showToast(`${product.nombre}: stock en 0 o muy bajo.`, 'warn');
    }
  };

  const handleAddModifiedProductDirect = (
    product: Product,
    selection: ModifiedOrderSelection,
  ) => {
    const avail = getEffectiveProductAvailability(product, stockItems);
    if (!avail.available) {
      showToast(
        avail.blockedByStockNames.length > 0
          ? `${product.nombre} agotado (${avail.blockedByStockNames[0]} OFF).`
          : `${product.nombre} no está disponible.`,
        'warn',
      );
      return;
    }
    const now = new Date().toISOString();
    const targetTab = selectedTabId ? (openTabs.find((t) => t.id === selectedTabId) ?? null) : null;

    if (!targetTab) {
      showToast('Selecciona o crea una cuenta primero.', 'warn');
      return;
    }

    const extrasSum = selection.extras.reduce((s, e) => s + e.priceUsd, 0);
    const optionsDelta = computeOptionPriceDeltaUsd(selection.selectedOptions);
    const unitUsd = round2(product.precioUsd + extrasSum + optionsDelta);
    const qty = Math.max(1, selection.quantity);

    const newItem: TabItem = {
      lineId: generateId('line'),
      productId: product.id,
      nombre: product.nombre,
      precioUsd: unitUsd,
      cantidad: qty,
      ...(selection.removed.length > 0 ? { removed: selection.removed } : {}),
      ...(selection.extras.length > 0 ? { extras: selection.extras } : {}),
      ...(selection.selectedOptions && selection.selectedOptions.length > 0
        ? { selectedOptions: selection.selectedOptions }
        : {}),
      ...(selection.mixer ? { mixerLabel: selection.mixer.label } : {}),
      ...(selection.mixer && selection.mixer.deductions.length > 0
        ? { mixerDeductions: selection.mixer.deductions }
        : {}),
      ...(selection.note ? { note: selection.note } : {}),
      station: product.station,
      isQuickBeer: product.isQuickBeer,
      prepStatus: 'pending',
      orderedAt: now,
      stockDeducted: true,
    };

    const usageBump = new Map([[product.id, qty]]);

    if (useCloud) {
      void mutateOpenTabItemsTx(
        targetTab.id,
        (currentItems) => [...currentItems, newItem],
        now,
      ).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
      applyStockDeltas([newItem], -1, usageBump);
    } else {
      const updatedTab: OpenTab = {
        ...targetTab,
        updatedAt: now,
        items: [...targetTab.items, newItem],
      };
      const exists = localState.openTabs.some((t) => t.id === updatedTab.id);
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: exists
          ? prev.openTabs.map((t) => (t.id === updatedTab.id ? updatedTab : t))
          : [...prev.openTabs, updatedTab],
        activeTabId: updatedTab.id,
      }));
      applyStockDeltas([newItem], -1, usageBump);
    }
  };

  const handleUpdateTabLineModifiers = (
    tabId: string,
    lineKey: string,
    product: Product,
    selection: ModifiedOrderSelection,
  ) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const now = new Date().toISOString();
    const extrasSum = selection.extras.reduce((s, e) => s + e.priceUsd, 0);
    const optionsDelta = computeOptionPriceDeltaUsd(selection.selectedOptions);
    const unitUsd = round2(product.precioUsd + extrasSum + optionsDelta);

    const applyModifierUpdate = (items: TabItem[]) =>
      items.map((item, idx) => {
        if (!matchesTabItemKey(item, idx, lineKey)) return item;
        const updatedItem: TabItem = {
          lineId: item.lineId ?? generateId('line'),
          productId: item.productId,
          nombre: item.nombre,
          precioUsd: unitUsd,
          cantidad: Math.max(1, selection.quantity),
          station: item.station,
          isQuickBeer: item.isQuickBeer,
          prepStatus: item.prepStatus,
          orderedAt: item.orderedAt,
          ...(item.stockDeducted ? { stockDeducted: true } : {}),
        };
        if (selection.removed.length > 0) updatedItem.removed = selection.removed;
        if (selection.extras.length > 0) updatedItem.extras = selection.extras;
        if (selection.selectedOptions && selection.selectedOptions.length > 0) {
          updatedItem.selectedOptions = selection.selectedOptions;
        }
        if (selection.mixer) {
          updatedItem.mixerLabel = selection.mixer.label;
          if (selection.mixer.deductions.length > 0) {
            updatedItem.mixerDeductions = selection.mixer.deductions;
          }
        }
        if (selection.note) updatedItem.note = selection.note;
        return updatedItem;
      });

    if (useCloud) {
      void mutateOpenTabItemsTx(tabId, applyModifierUpdate, now).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
    } else {
      const updatedTab: OpenTab = {
        ...target,
        updatedAt: now,
        items: applyModifierUpdate(target.items),
      };
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updatedTab : t)),
      }));
    }
    showToast('Opciones actualizadas.', 'success');
  };

  const handleSetConfirmedItemQty = (tabId: string, itemKey: string, nextQty: number) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const prevIdx = target.items.findIndex((i, idx) => matchesTabItemKey(i, idx, itemKey));
    if (prevIdx < 0) return;
    const prevItem = target.items[prevIdx];
    const now = new Date().toISOString();
    const safeQty = Math.max(0, Math.floor(nextQty));
    const deltaQty = safeQty - prevItem.cantidad;
    if (deltaQty === 0) return;

    const mutateQty = (items: TabItem[]) => {
      const liveIdx = items.findIndex((i, idx) => matchesTabItemKey(i, idx, itemKey));
      if (liveIdx < 0) return null;
      return safeQty === 0
        ? items.filter((_, idx) => idx !== liveIdx)
        : items.map((i, idx) => (idx === liveIdx ? { ...i, cantidad: safeQty } : i));
    };

    if (useCloud) {
      void mutateOpenTabItemsTx(tabId, mutateQty, now)
        .then((res) => {
          if (!res.ok) return;
          if (prevItem.stockDeducted && deltaQty !== 0) {
            applyStockDeltas(
              [{ ...prevItem, cantidad: Math.abs(deltaQty) }],
              deltaQty > 0 ? -1 : 1,
            );
          }
          showToast(safeQty === 0 ? 'Producto quitado.' : 'Cantidad actualizada.', 'success', () => {
            const restoreTime = new Date().toISOString();
            void mutateOpenTabItemsTx(
              tabId,
              (cur) => {
                const liveIdx = cur.findIndex((i, idx) => matchesTabItemKey(i, idx, itemKey));
                if (liveIdx >= 0) {
                  return cur.map((i, idx) =>
                    idx === liveIdx ? { ...i, cantidad: prevItem.cantidad } : i,
                  );
                }
                return [...cur, prevItem];
              },
              restoreTime,
            ).catch(() => {
              showToast('No se pudo restaurar el ítem.', 'danger');
            });
            if (prevItem.stockDeducted && deltaQty !== 0) {
              applyStockDeltas(
                [{ ...prevItem, cantidad: Math.abs(deltaQty) }],
                deltaQty > 0 ? 1 : -1,
              );
            }
            showToast('Cambio deshecho.', 'neutral');
          });
        })
        .catch(() => {
          showToast('No se pudo actualizar la cuenta.', 'danger');
        });
    } else {
      const nextItems = mutateQty(target.items) ?? target.items;
      const updated: OpenTab = { ...target, updatedAt: now, items: nextItems };
      const prevOpenTabs = localState.openTabs;
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
      if (prevItem.stockDeducted && deltaQty !== 0) {
        applyStockDeltas(
          [{ ...prevItem, cantidad: Math.abs(deltaQty) }],
          deltaQty > 0 ? -1 : 1,
        );
      }
      showToast(safeQty === 0 ? 'Producto quitado.' : 'Cantidad actualizada.', 'success', () => {
        setLocalState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          openTabs: prevOpenTabs,
        }));
        if (prevItem.stockDeducted && deltaQty !== 0) {
          applyStockDeltas(
            [{ ...prevItem, cantidad: Math.abs(deltaQty) }],
            deltaQty > 0 ? 1 : -1,
          );
        }
        showToast('Cambio deshecho.', 'neutral');
      });
    }
  };

  const handleAddToboToTab = (product: Product, initialBeers: ToboRoundBeer[]) => {
    const targetTab = selectedTabId ? (openTabs.find((t) => t.id === selectedTabId) ?? null) : null;
    if (!targetTab) {
      showToast('Selecciona o crea una cuenta primero.', 'warn');
      return;
    }
    const now = new Date().toISOString();
    const totalUnits = Math.max(1, Math.floor(product.toboUnits ?? 10));
    const allowedBeerIds =
      product.toboBeerIds && product.toboBeerIds.length > 0
        ? product.toboBeerIds
        : [...TOBO_12_BEER_IDS];

    let delivered = 0;
    const rounds = [];
    const beerTx: Array<{ productId: string; delta: number }> = [];

    if (initialBeers.length > 0) {
      const applied = applyToboDeliveryRound({
        currentDelivered: 0,
        totalUnits,
        allowedBeerIds,
        beers: initialBeers,
        byName: actorName,
        atIso: now,
      });
      if (!applied.ok) {
        showToast(applied.error ?? 'Tanda inválida.', 'danger');
        return;
      }
      delivered = applied.nextDelivered;
      if (applied.round) rounds.push(applied.round);
      for (const d of applied.beerDeductions) {
        beerTx.push({ productId: d.productId, delta: -d.qty });
      }
    }

    const newItem: TabItem = {
      lineId: generateId('tobo'),
      productId: product.id,
      nombre: product.nombre,
      precioUsd: product.precioUsd,
      cantidad: 1,
      station: 'barra',
      isQuickBeer: true,
      isTobo: true,
      toboTotal: totalUnits,
      toboDelivered: delivered,
      toboBeerIds: allowedBeerIds,
      toboRounds: rounds,
      prepStatus: delivered >= totalUnits ? 'delivered' : 'pending',
      orderedAt: now,
      stockDeducted: true,
    };

    const updatedTab: OpenTab = {
      ...targetTab,
      updatedAt: now,
      items: [...targetTab.items, newItem],
    };

    if (useCloud) {
      void upsertOpenTabDoc(updatedTab).catch(() => {
        showToast('No se pudo guardar el tobo.', 'danger');
      });
      if (beerTx.length > 0) {
        void adjustProductsStockTx(beerTx).catch(() => undefined);
      }
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === updatedTab.id ? updatedTab : t)),
        products: prev.products.map((p) => {
          const hit = beerTx.find((tx) => tx.productId === p.id);
          return hit ? { ...p, stock: Math.max(0, round2(p.stock + hit.delta)) } : p;
        }),
      }));
    }

    showToast(
      delivered > 0
        ? `Tobo agregado (${delivered}/${totalUnits} entregadas).`
        : `Tobo agregado (por rondas 0/${totalUnits}).`,
      'success',
    );
  };

  const handleDeliverToboRoundOnTab = (
    tabId: string,
    lineKey: string,
    beers: ToboRoundBeer[],
  ) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const idx = target.items.findIndex((i, iIdx) => matchesTabItemKey(i, iIdx, lineKey));
    if (idx < 0) return;
    const item = target.items[idx];
    const now = new Date().toISOString();
    const totalUnits = item.toboTotal ?? 10;
    const currentDelivered = item.toboDelivered ?? 0;
    const allowedBeerIds = item.toboBeerIds ?? [...TOBO_12_BEER_IDS];

    const applied = applyToboDeliveryRound({
      currentDelivered,
      totalUnits,
      allowedBeerIds,
      beers,
      byName: actorName,
      atIso: now,
    });
    if (!applied.ok || !applied.round) {
      showToast(applied.error ?? 'Tanda inválida.', 'danger');
      return;
    }

    const beerTx = applied.beerDeductions.map((d) => ({
      productId: d.productId,
      delta: -d.qty,
    }));
    const nextItem: TabItem = {
      ...item,
      toboDelivered: applied.nextDelivered,
      toboRounds: [...(item.toboRounds ?? []), applied.round],
      prepStatus: applied.nextDelivered >= totalUnits ? 'delivered' : 'pending',
    };
    const updateRoundItems = (items: TabItem[]) =>
      items.map((it, iIdx) => (matchesTabItemKey(it, iIdx, lineKey) ? nextItem : it));

    if (useCloud) {
      void mutateOpenTabItemsTx(tabId, updateRoundItems, now).catch(() => {
        showToast('No se pudo actualizar el tobo.', 'danger');
      });
      if (beerTx.length > 0) {
        void adjustProductsStockTx(beerTx).catch(() => undefined);
      }
    } else {
      const updatedTab: OpenTab = {
        ...target,
        updatedAt: now,
        items: updateRoundItems(target.items),
      };
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updatedTab : t)),
        products: prev.products.map((p) => {
          const hit = beerTx.find((tx) => tx.productId === p.id);
          return hit ? { ...p, stock: Math.max(0, round2(p.stock + hit.delta)) } : p;
        }),
      }));
    }

    showToast(
      `Tanda entregada (${applied.nextDelivered}/${totalUnits}).`,
      applied.nextDelivered >= totalUnits ? 'success' : 'neutral',
    );
  };

  const handleQuickDecrementProduct = (tabId: string, productId: string) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    let foundIdx = -1;
    for (let i = target.items.length - 1; i >= 0; i -= 1) {
      const item = target.items[i];
      if (
        item.productId === productId &&
        !hasItemModifiers(item) &&
        (item.prepStatus === undefined || item.prepStatus === 'pending')
      ) {
        foundIdx = i;
        break;
      }
    }
    if (foundIdx < 0) {
      for (let i = target.items.length - 1; i >= 0; i -= 1) {
        if (target.items[i].productId === productId) {
          foundIdx = i;
          break;
        }
      }
    }
    if (foundIdx < 0) return;
    const item = target.items[foundIdx];
    const key = item.lineId ?? `${item.productId}_${foundIdx}`;
    handleSetConfirmedItemQty(tabId, key, Math.max(0, item.cantidad - 1));
  };

  const handleOpenTabInComanda = (tabId: string) => {
    setSelectedTabId(tabId);
    if (!useCloud) {
      setLocalState((prev) => ({ ...prev, activeTabId: tabId }));
    }
    setActiveNav('comanda');
  };

  const handleCreateTabAndOpen = (name: string, options?: { kind?: OrderKind }) => {
    handleCreateTab(name, options);
    setActiveNav('comanda');
  };

  const handleUpdateDraftQty = (tabId: string, itemKey: string, delta: number) => {
    const now = new Date().toISOString();
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const nextDraft = (target.draftItems ?? [])
      .map((item, idx) =>
        matchesTabItemKey(item, idx, itemKey)
          ? { ...item, cantidad: item.cantidad + delta }
          : item,
      )
      .filter((item) => item.cantidad > 0);
    const updated: OpenTab = {
      ...target,
      updatedAt: now,
      draftItems: nextDraft.length > 0 ? nextDraft : undefined,
    };
    if (useCloud) {
      void upsertOpenTabDoc(updated).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
    }
  };

  const handleDiscardDraft = (tabId: string) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const now = new Date().toISOString();
    const updated: OpenTab = { ...target, updatedAt: now, draftItems: undefined };

    if (useCloud) {
      void upsertOpenTabDoc(updated).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
      showToast('Ronda descartada.', 'neutral', () => {
        void upsertOpenTabDoc({ ...target, updatedAt: new Date().toISOString() }).catch(() => {
          showToast('No se pudo guardar la cuenta.', 'danger');
        });
        showToast('Ronda restaurada.', 'success');
      });
    } else {
      const prevOpenTabs = localState.openTabs;
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
      showToast('Ronda descartada.', 'neutral', () => {
        setLocalState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          openTabs: prevOpenTabs,
        }));
        showToast('Ronda restaurada.', 'success');
      });
    }
  };

  const handleRepeatLastRound = (tabId: string) => {
    const now = new Date().toISOString();
    const target = openTabs.find((t) => t.id === tabId);
    const lastRound = target?.lastRoundItems ?? [];
    if (!target || lastRound.length === 0) return;

    const productMap = new Map(products.map((p) => [p.id, p]));
    const mergedDraft = [...(target.draftItems ?? [])];
    for (const rItem of lastRound) {
      const live = productMap.get(rItem.productId);
      if (live && !getEffectiveProductAvailability(live, stockItems).available) continue;
      const extrasSum = (rItem.extras ?? []).reduce((s, e) => s + e.priceUsd, 0);
      const optionsDelta = computeOptionPriceDeltaUsd(rItem.selectedOptions);
      const freshName = live ? live.nombre : rItem.nombre;
      const freshPrice = live ? round2(live.precioUsd + extrasSum + optionsDelta) : rItem.precioUsd;
      if (!hasItemModifiers(rItem)) {
        const idx = mergedDraft.findIndex(
          (i) => i.productId === rItem.productId && !hasItemModifiers(i),
        );
        if (idx >= 0) {
          mergedDraft[idx] = {
            ...mergedDraft[idx],
            nombre: freshName,
            precioUsd: freshPrice,
            cantidad: mergedDraft[idx].cantidad + rItem.cantidad,
          };
          continue;
        }
      }
      mergedDraft.push({
        ...rItem,
        lineId: hasItemModifiers(rItem) ? generateId('line') : undefined,
        nombre: freshName,
        precioUsd: freshPrice,
      });
    }

    const updated: OpenTab = { ...target, updatedAt: now, draftItems: mergedDraft };
    if (useCloud) {
      void upsertOpenTabDoc(updated).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
    }
  };

  const handleCommitDraftRound = (tabId: string) => {
    const target = openTabs.find((t) => t.id === tabId);
    const draft = target?.draftItems ?? [];
    if (!target || draft.length === 0) return;

    const now = new Date().toISOString();
    const addedUnits = draft.reduce((sum, item) => sum + item.cantidad, 0);
    const usageBump = new Map<string, number>();
    for (const item of draft) {
      usageBump.set(item.productId, (usageBump.get(item.productId) ?? 0) + item.cantidad);
    }

    const merged = [...target.items];
    for (const dItem of draft) {
      const keepSeparate =
        hasItemModifiers(dItem) || dItem.station === 'cocina' || !dItem.isQuickBeer;
      if (!keepSeparate) {
        const idx = merged.findIndex(
          (i) => i.productId === dItem.productId && !hasItemModifiers(i),
        );
        if (idx >= 0) {
          merged[idx] = {
            ...merged[idx],
            nombre: dItem.nombre,
            precioUsd: dItem.precioUsd,
            cantidad: merged[idx].cantidad + dItem.cantidad,
            prepStatus: 'pending',
            orderedAt: now,
            stockDeducted: true,
          };
          continue;
        }
      }
      merged.push({
        ...dItem,
        lineId: dItem.lineId ?? generateId('line'),
        prepStatus: 'pending',
        orderedAt: now,
        stockDeducted: true,
      });
    }

    const updatedTab: OpenTab = {
      ...target,
      updatedAt: now,
      items: merged,
      draftItems: undefined,
      lastRoundItems: draft.map((d) => ({ ...d })),
    };

    if (useCloud) {
      void upsertOpenTabDoc(updatedTab).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
      applyStockDeltas(draft, -1, usageBump);
      if (addedUnits > 0) {
        showToast(`Ronda confirmada (+${addedUnits} uds).`, 'success', () => {
          void upsertOpenTabDoc({ ...target, updatedAt: new Date().toISOString() }).catch(() => {
            showToast('No se pudo guardar la cuenta.', 'danger');
          });
          applyStockDeltas(draft, 1);
          showToast('Ronda deshecha.', 'neutral');
        });
      }
    } else {
      const prevOpenTabs = localState.openTabs;
      const prevProducts = localState.products;
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updatedTab : t)),
      }));
      applyStockDeltas(draft, -1, usageBump);
      if (addedUnits > 0) {
        showToast(`Ronda confirmada (+${addedUnits} uds).`, 'success', () => {
          setLocalState((prev) => ({
            ...prev,
            updatedAt: new Date().toISOString(),
            openTabs: prevOpenTabs,
            products: prevProducts,
          }));
          applyStockDeltas(draft, 1);
          showToast('Ronda deshecha.', 'neutral');
        });
      }
    }
  };

  const handleSplitTabItems = (
    fromTabId: string,
    moves: ReadonlyArray<{ lineKey: string; quantity: number }>,
    target: { kind: 'existing'; tabId: string } | { kind: 'new'; name: string },
  ) => {
    const now = new Date().toISOString();
    const sourceTab = openTabs.find((t) => t.id === fromTabId);
    if (!sourceTab) return;

    const { movedItems, nextSourceItems, totalMoved } = splitTabItemsByLineKey(
      sourceTab.items,
      moves,
    );

    if (movedItems.length === 0) return;

    const destinationLabel =
      target.kind === 'existing'
        ? (openTabs.find((t) => t.id === target.tabId)?.nombre ?? '')
        : target.name.trim() || 'Cuenta separada';

    const updatedSource: OpenTab = { ...sourceTab, updatedAt: now, items: nextSourceItems };

    if (useCloud) {
      void upsertOpenTabDoc(updatedSource).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
      if (target.kind === 'existing') {
        const destTab = openTabs.find((t) => t.id === target.tabId);
        if (destTab) {
          const merged = [...destTab.items];
          for (const mItem of movedItems) {
            if (!hasItemModifiers(mItem)) {
              const idx = merged.findIndex(
                (i) => i.productId === mItem.productId && !hasItemModifiers(i),
              );
              if (idx >= 0) {
                merged[idx] = { ...merged[idx], cantidad: merged[idx].cantidad + mItem.cantidad };
                continue;
              }
            }
            merged.push({ ...mItem, lineId: generateId('line') });
          }
          void upsertOpenTabDoc({ ...destTab, updatedAt: now, items: merged }).catch(() => {
            showToast('No se pudo guardar la cuenta.', 'danger');
          });
        }
      } else {
        const createdTab: OpenTab = {
          id: generateId('tab'),
          nombre: destinationLabel,
          serviceType: sourceTab.serviceType ?? 'local',
          createdByUid: actorUid,
          createdByName: actorName,
          createdAt: now,
          updatedAt: now,
          items: movedItems,
        };
        void upsertOpenTabDoc(createdTab).catch(() => {
          showToast('No se pudo guardar la cuenta.', 'danger');
        });
      }
      if (destinationLabel && totalMoved > 0) {
        showToast(`Movidas ${totalMoved} uds a ${destinationLabel}.`, 'success');
      }
    } else {
      const prevOpenTabs = localState.openTabs;
      setLocalState((prev) => {
        let nextTabs = prev.openTabs.map((tab) => (tab.id === fromTabId ? updatedSource : tab));
        if (target.kind === 'existing') {
          nextTabs = nextTabs.map((tab) => {
            if (tab.id !== target.tabId) return tab;
            const merged = [...tab.items];
            for (const mItem of movedItems) {
              const idx = merged.findIndex(
                (i) => i.productId === mItem.productId && !hasItemModifiers(i),
              );
              if (idx >= 0 && !hasItemModifiers(mItem)) {
                merged[idx] = { ...merged[idx], cantidad: merged[idx].cantidad + mItem.cantidad };
              } else {
                merged.push({ ...mItem });
              }
            }
            return { ...tab, updatedAt: now, items: merged };
          });
        } else {
          const createdTab: OpenTab = {
            id: generateId('tab'),
            nombre: destinationLabel,
            serviceType: sourceTab.serviceType ?? 'local',
            createdAt: now,
            updatedAt: now,
            items: movedItems,
          };
          nextTabs = [...nextTabs, createdTab];
        }
        return { ...prev, updatedAt: now, openTabs: nextTabs };
      });
      if (destinationLabel && totalMoved > 0) {
        showToast(`Movidas ${totalMoved} uds a ${destinationLabel}.`, 'success', () => {
          setLocalState((prev) => ({
            ...prev,
            updatedAt: new Date().toISOString(),
            openTabs: prevOpenTabs,
          }));
          showToast('Separación deshecha.', 'neutral');
        });
      }
    }
  };

  // --- Station Queues (Cocina & Barra) ---
  const emitStationAlert = (params: {
    station: 'cocina' | 'barra';
    action: 'cancelled' | 'waste';
    tabId: string;
    tabName: string;
    itemName: string;
    quantity: number;
    reason: string;
    note?: string;
    now: Date;
  }) => {
    const nowIso = params.now.toISOString();
    const alert: StationAlert = {
      id: generateId('salert'),
      dayKey: getBusinessDayKey(params.now, settings.shiftCutoffHour),
      station: params.station,
      action: params.action,
      tabId: params.tabId,
      tabName: params.tabName,
      itemName: params.itemName,
      quantity: params.quantity,
      reason: params.reason,
      ...(params.note?.trim() ? { note: params.note.trim().slice(0, 300) } : {}),
      byUid: actorUid,
      byName: actorName,
      createdAt: nowIso,
    };
    if (useCloud) {
      void saveStationAlertDoc(alert).catch(() => undefined);
    } else if (setLocalStationAlerts) {
      setLocalStationAlerts((prev) => [alert, ...prev].slice(0, 60));
    }
  };

  const handleUpdateItemPrepStatus = (tabId: string, lineKey: string, nextStatus: PrepStatus) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const now = new Date().toISOString();
    const mutate = (items: TabItem[]) =>
      items.map((item, idx) =>
        matchesTabItemKey(item, idx, lineKey) ? { ...item, prepStatus: nextStatus } : item,
      );
    if (useCloud) {
      void mutateOpenTabItemsTx(tabId, mutate, now).catch(() => {
        showToast('No se pudo actualizar el estado.', 'danger');
      });
    } else {
      const updated: OpenTab = {
        ...target,
        updatedAt: now,
        items: mutate(target.items),
      };
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
    }
  };

  const handleCancelPendingItem = (
    tabId: string,
    lineKey: string,
    reason?: string,
    note?: string,
  ) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const matchedIdx = target.items.findIndex((i, idx) => matchesTabItemKey(i, idx, lineKey));
    if (matchedIdx < 0) return;
    const matchedItem = target.items[matchedIdx];
    const nowDate = new Date();
    const now = nowDate.toISOString();
    const station: 'cocina' | 'barra' = matchedItem.station === 'cocina' ? 'cocina' : 'barra';
    const cleanReason = reason?.trim() || 'Cancelado antes de preparar';

    const mutate = (items: TabItem[]) => {
      const idx = items.findIndex((item, itemIdx) => matchesTabItemKey(item, itemIdx, lineKey));
      if (idx < 0) return null;
      return items.filter((_, itemIdx) => itemIdx !== idx);
    };

    const finishSideEffects = () => {
      if (matchedItem.stockDeducted) {
        applyStockDeltas([matchedItem], 1);
      }
      emitStationAlert({
        station,
        action: 'cancelled',
        tabId: target.id,
        tabName: target.nombre,
        itemName: matchedItem.nombre,
        quantity: matchedItem.cantidad,
        reason: cleanReason,
        note,
        now: nowDate,
      });
      showToast(
        `Cancelado (${cleanReason}) · devuelto al stock y avisado a Caja.`,
        'neutral',
      );
    };

    if (useCloud) {
      void mutateOpenTabItemsTx(tabId, mutate, now)
        .then((res) => {
          if (res.ok) finishSideEffects();
        })
        .catch(() => {
          showToast('No se pudo cancelar el pedido.', 'danger');
        });
    } else {
      const nextItems = mutate(target.items) ?? target.items;
      const updated: OpenTab = { ...target, updatedAt: now, items: nextItems };
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
      finishSideEffects();
    }
  };

  const handleReturnSentItemToStock = (tabId: string, lineKey: string, qtyToRemove = 1) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const idx = target.items.findIndex((i, itemIdx) => matchesTabItemKey(i, itemIdx, lineKey));
    if (idx < 0) return;
    const item = target.items[idx];
    const removeQty = Math.min(item.cantidad, Math.max(1, Math.floor(qtyToRemove)));
    const now = new Date().toISOString();

    const mutate = (items: TabItem[]) => {
      const liveIdx = items.findIndex((i, itemIdx) => matchesTabItemKey(i, itemIdx, lineKey));
      if (liveIdx < 0) return null;
      const liveItem = items[liveIdx];
      const nextQty = liveItem.cantidad - removeQty;
      return nextQty <= 0
        ? items.filter((_, itemIdx) => itemIdx !== liveIdx)
        : items.map((it, itemIdx) => (itemIdx === liveIdx ? { ...it, cantidad: nextQty } : it));
    };

    if (useCloud) {
      void mutateOpenTabItemsTx(tabId, mutate, now)
        .then((res) => {
          if (!res.ok) return;
          if (item.stockDeducted) {
            applyStockDeltas([{ ...item, cantidad: removeQty }], 1);
          }
          showToast(`Devuelto al stock: ${removeQty}× ${item.nombre}.`, 'success');
        })
        .catch(() => {
          showToast('No se pudo actualizar la cuenta.', 'danger');
        });
    } else {
      const nextItems = mutate(target.items) ?? target.items;
      const updated: OpenTab = { ...target, updatedAt: now, items: nextItems };
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
      if (item.stockDeducted) {
        applyStockDeltas([{ ...item, cantidad: removeQty }], 1);
      }
      showToast(`Devuelto al stock: ${removeQty}× ${item.nombre}.`, 'success');
    }
  };

  const handleReportItemWaste = (
    tab: OpenTab,
    item: TabItem,
    lineKey: string,
    options?: {
      reason?: string;
      quantity?: number;
      note?: string;
      fromStation?: 'cocina' | 'barra';
    },
  ) => {
    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = getBusinessDayKey(now, settings.shiftCutoffHour);
    const wasteQty = Math.min(item.cantidad, Math.max(1, Math.floor(options?.quantity ?? item.cantidad)));
    const wasteItem: TabItem = { ...item, cantidad: wasteQty };
    const cleanReason = options?.reason?.trim() || 'Devuelto / dañado';
    const station: 'cocina' | 'barra' =
      options?.fromStation ?? (item.station === 'cocina' ? 'cocina' : 'barra');
    const summaryNote = [buildTabItemNoteSummary(item), options?.note?.trim()]
      .filter(Boolean)
      .join(' · ');

    // 1. Remove only the wasted quantity from open tab atomically
    const mutate = (items: TabItem[]) => {
      const liveIdx = items.findIndex((i, idx) => matchesTabItemKey(i, idx, lineKey));
      if (liveIdx < 0) return null;
      const liveItem = items[liveIdx];
      const nextQty = liveItem.cantidad - wasteQty;
      return nextQty <= 0
        ? items.filter((_, idx) => idx !== liveIdx)
        : items.map((it, idx) => (idx === liveIdx ? { ...it, cantidad: nextQty } : it));
    };

    // 2. Deduct stock ONLY if not already deducted when the round was sent
    const shouldDeduct = !item.stockDeducted;

    const log: WasteLog = {
      id: generateId('waste'),
      dayKey,
      area: station,
      source: 'cuenta',
      tabName: tab.nombre,
      itemName: item.nombre,
      quantity: wasteQty,
      unit: 'uds',
      reason: cleanReason,
      ...(summaryNote ? { note: summaryNote } : {}),
      valueUsd: round2(item.precioUsd * wasteQty),
      reportedByUid: actorUid,
      reportedByName: actorName,
      createdAt: nowIso,
    };

    const finishSideEffects = () => {
      if (useCloud) {
        void saveWasteLogDoc(log).catch(() => {
          showToast('No se pudo registrar la merma.', 'danger');
        });
      } else {
        setLocalWasteLogs((prev) => [log, ...prev]);
      }
      if (shouldDeduct) {
        applyStockDeltas([wasteItem], -1);
      }
      if (options?.fromStation) {
        emitStationAlert({
          station: options.fromStation,
          action: 'waste',
          tabId: tab.id,
          tabName: tab.nombre,
          itemName: item.nombre,
          quantity: wasteQty,
          reason: cleanReason,
          note: options.note,
          now,
        });
      }
      showToast(
        options?.fromStation
          ? `Merma registrada (${cleanReason}) y avisado a Caja.`
          : `Merma registrada: ${wasteQty}× ${item.nombre}.`,
        'warn',
      );
    };

    if (useCloud) {
      void mutateOpenTabItemsTx(tab.id, mutate, nowIso)
        .then((res) => {
          if (res.ok) finishSideEffects();
        })
        .catch(() => {
          showToast('No se pudo quitar el producto de la cuenta.', 'danger');
        });
    } else {
      const nextItems = mutate(tab.items) ?? tab.items;
      const updatedTab: OpenTab = { ...tab, updatedAt: nowIso, items: nextItems };
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        openTabs: prev.openTabs.map((t) => (t.id === tab.id ? updatedTab : t)),
      }));
      finishSideEffects();
    }
  };

  return {
    handleSelectTab,
    handleCreateTab,
    handleRenameTab,
    handleUpdateTabService,
    handleDeleteTab,
    handleAddProductToDraft,
    handleAddModifiedProductToDraft,
    handleAddProductDirect,
    handleAddModifiedProductDirect,
    handleUpdateTabLineModifiers,
    handleQuickDecrementProduct,
    handleOpenTabInComanda,
    handleCreateTabAndOpen,
    handleUpdateDraftQty,
    handleDiscardDraft,
    handleRepeatLastRound,
    handleCommitDraftRound,
    handleSetConfirmedItemQty,
    handleAddToboToTab,
    handleDeliverToboRoundOnTab,
    handleReturnSentItemToStock,
    handleSplitTabItems,
    handleUpdateItemPrepStatus,
    handleCancelPendingItem,
    handleReportItemWaste,
  };
}
