import type { Dispatch, SetStateAction } from 'react';
import type { ModifiedOrderSelection } from '../components/ItemModifierSheet';
import {
  decrementProductsStockTx,
  deleteOpenTabDoc,
  incrementProductUsageDoc,
  saveWasteLogDoc,
  updateOpenTabItemsDoc,
  upsertOpenTabDoc,
} from '../firebase/db.ts';
import type {
  AppSettings,
  AppState,
  NavTab,
  OpenTab,
  PrepStatus,
  Product,
  TabItem,
  TabServiceType,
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
  openTabs: OpenTab[];
  selectedTabId: string | null;
  localState: AppState;
  setLocalState: Dispatch<SetStateAction<AppState>>;
  setLocalWasteLogs: Dispatch<SetStateAction<WasteLog[]>>;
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
  openTabs,
  selectedTabId,
  localState,
  setLocalState,
  setLocalWasteLogs,
  setSelectedTabId,
  setActiveNav,
  showToast,
}: UseTabActionsParams) {
  // --- Tabs / Comandas ---
  const handleSelectTab = (tabId: string) => {
    setSelectedTabId(tabId);
    if (!useCloud) {
      setLocalState((prev) => ({ ...prev, activeTabId: tabId }));
    }
  };

  const handleCreateTab = (name: string) => {
    const now = new Date().toISOString();
    const normalized = normalizeText(name);
    const isDetallado = normalized.startsWith('detallado');
    const serviceType: TabServiceType = normalized.includes('llevar')
      ? 'llevar'
      : normalized.includes('delivery')
        ? 'delivery'
        : 'local';
    const newTab: OpenTab = {
      id: generateId('tab'),
      nombre: name,
      ...(isDetallado ? { kind: 'detallado' as const } : {}),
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
    showToast(`Cuenta "${name}" creada.`, 'success');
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
    const remaining = openTabs.filter((t) => t.id !== tabId);
    const nextActive = selectedTabId === tabId ? (remaining[0]?.id ?? null) : selectedTabId;
    setSelectedTabId(nextActive);

    if (useCloud) {
      void deleteOpenTabDoc(tabId).catch(() => {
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
      showToast('Cuenta cancelada.', 'neutral', () => {
        setLocalState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          openTabs: prevOpenTabs,
          activeTabId: prevActiveId,
        }));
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
    let targetTab = openTabs.find((t) => t.id === selectedTabId) ?? openTabs[0] ?? null;

    if (!targetTab) {
      targetTab = {
        id: generateId('tab'),
        nombre: 'Mesa 1',
        serviceType: 'local',
        createdByUid: actorUid,
        createdByName: actorName,
        createdAt: now,
        updatedAt: now,
        items: [],
        draftItems: [],
      };
      setSelectedTabId(targetTab.id);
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
      const exists = localState.openTabs.some((t) => t.id === updatedTab.id);
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: exists
          ? prev.openTabs.map((t) => (t.id === updatedTab.id ? updatedTab : t))
          : [...prev.openTabs, updatedTab],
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
    let targetTab = openTabs.find((t) => t.id === selectedTabId) ?? openTabs[0] ?? null;

    if (!targetTab) {
      targetTab = {
        id: generateId('tab'),
        nombre: 'Mesa 1',
        serviceType: 'local',
        createdByUid: actorUid,
        createdByName: actorName,
        createdAt: now,
        updatedAt: now,
        items: [],
        draftItems: [],
      };
      setSelectedTabId(targetTab.id);
    }

    const extrasSum = selection.extras.reduce((s, e) => s + e.priceUsd, 0);
    const unitUsd = round2(product.precioUsd + extrasSum);

    const newItem: TabItem = {
      lineId: generateId('line'),
      productId: product.id,
      nombre: product.nombre,
      precioUsd: unitUsd,
      cantidad: Math.max(1, selection.quantity),
      ...(selection.removed.length > 0 ? { removed: selection.removed } : {}),
      ...(selection.extras.length > 0 ? { extras: selection.extras } : {}),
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
      const exists = localState.openTabs.some((t) => t.id === updatedTab.id);
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: exists
          ? prev.openTabs.map((t) => (t.id === updatedTab.id ? updatedTab : t))
          : [...prev.openTabs, updatedTab],
        activeTabId: updatedTab.id,
      }));
    }
  };

  const handleAddProductDirect = (product: Product) => {
    if (product.available === false) {
      showToast(`${product.nombre} no está disponible.`, 'warn');
      return;
    }
    const now = new Date().toISOString();
    let targetTab = openTabs.find((t) => t.id === selectedTabId) ?? openTabs[0] ?? null;

    if (!targetTab) {
      targetTab = {
        id: generateId('tab'),
        nombre: 'Mesa 1',
        serviceType: 'local',
        createdByUid: actorUid,
        createdByName: actorName,
        createdAt: now,
        updatedAt: now,
        items: [],
      };
      setSelectedTabId(targetTab.id);
    }

    const existingIdx = targetTab.items.findIndex(
      (i) =>
        i.productId === product.id &&
        !hasItemModifiers(i) &&
        (i.prepStatus === undefined || i.prepStatus === 'pending' || Boolean(product.isQuickBeer)),
    );

    const nextItems: TabItem[] =
      existingIdx >= 0
        ? targetTab.items.map((i, idx) =>
            idx === existingIdx
              ? {
                  ...i,
                  nombre: product.nombre,
                  precioUsd: product.precioUsd,
                  cantidad: i.cantidad + 1,
                  orderedAt: now,
                }
              : i,
          )
        : [
            ...targetTab.items,
            {
              lineId: generateId('line'),
              productId: product.id,
              nombre: product.nombre,
              precioUsd: product.precioUsd,
              cantidad: 1,
              station: product.station,
              isQuickBeer: product.isQuickBeer,
              prepStatus: 'pending',
              orderedAt: now,
            },
          ];

    const totalInTab = nextItems
      .filter((i) => i.productId === product.id)
      .reduce((s, i) => s + i.cantidad, 0);
    const exceeded = totalInTab > product.stock;
    const updatedTab: OpenTab = { ...targetTab, updatedAt: now, items: nextItems };

    if (useCloud) {
      void upsertOpenTabDoc(updatedTab).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
      void incrementProductUsageDoc(product.id, 1).catch(() => undefined);
    } else {
      const exists = localState.openTabs.some((t) => t.id === updatedTab.id);
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) =>
          p.id === product.id ? { ...p, usageCount: p.usageCount + 1 } : p,
        ),
        openTabs: exists
          ? prev.openTabs.map((t) => (t.id === updatedTab.id ? updatedTab : t))
          : [...prev.openTabs, updatedTab],
        activeTabId: updatedTab.id,
      }));
    }

    if (exceeded) {
      showToast(`Supera stock (${product.stock} disp.)`, 'warn');
    }
  };

  const handleAddModifiedProductDirect = (
    product: Product,
    selection: ModifiedOrderSelection,
  ) => {
    const now = new Date().toISOString();
    let targetTab = openTabs.find((t) => t.id === selectedTabId) ?? openTabs[0] ?? null;

    if (!targetTab) {
      targetTab = {
        id: generateId('tab'),
        nombre: 'Mesa 1',
        serviceType: 'local',
        createdByUid: actorUid,
        createdByName: actorName,
        createdAt: now,
        updatedAt: now,
        items: [],
      };
      setSelectedTabId(targetTab.id);
    }

    const extrasSum = selection.extras.reduce((s, e) => s + e.priceUsd, 0);
    const unitUsd = round2(product.precioUsd + extrasSum);
    const qty = Math.max(1, selection.quantity);

    const newItem: TabItem = {
      lineId: generateId('line'),
      productId: product.id,
      nombre: product.nombre,
      precioUsd: unitUsd,
      cantidad: qty,
      ...(selection.removed.length > 0 ? { removed: selection.removed } : {}),
      ...(selection.extras.length > 0 ? { extras: selection.extras } : {}),
      ...(selection.mixer ? { mixerLabel: selection.mixer.label } : {}),
      ...(selection.mixer && selection.mixer.deductions.length > 0
        ? { mixerDeductions: selection.mixer.deductions }
        : {}),
      ...(selection.note ? { note: selection.note } : {}),
      station: product.station,
      isQuickBeer: product.isQuickBeer,
      prepStatus: 'pending',
      orderedAt: now,
    };

    const updatedTab: OpenTab = {
      ...targetTab,
      updatedAt: now,
      items: [...targetTab.items, newItem],
    };

    if (useCloud) {
      void upsertOpenTabDoc(updatedTab).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
      void incrementProductUsageDoc(product.id, qty).catch(() => undefined);
    } else {
      const exists = localState.openTabs.some((t) => t.id === updatedTab.id);
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) =>
          p.id === product.id ? { ...p, usageCount: p.usageCount + qty } : p,
        ),
        openTabs: exists
          ? prev.openTabs.map((t) => (t.id === updatedTab.id ? updatedTab : t))
          : [...prev.openTabs, updatedTab],
        activeTabId: updatedTab.id,
      }));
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
    const unitUsd = round2(product.precioUsd + extrasSum);

    const nextItems = target.items.map((item, idx) => {
      if (!matchesTabItemKey(item, idx, lineKey)) return item;
      const updatedItem: TabItem = {
        lineId: item.lineId,
        productId: item.productId,
        nombre: item.nombre,
        precioUsd: unitUsd,
        cantidad: Math.max(1, selection.quantity),
        station: item.station,
        isQuickBeer: item.isQuickBeer,
        prepStatus: item.prepStatus,
        orderedAt: item.orderedAt,
      };
      if (selection.removed.length > 0) updatedItem.removed = selection.removed;
      if (selection.extras.length > 0) updatedItem.extras = selection.extras;
      if (selection.mixer) {
        updatedItem.mixerLabel = selection.mixer.label;
        if (selection.mixer.deductions.length > 0) {
          updatedItem.mixerDeductions = selection.mixer.deductions;
        }
      }
      if (selection.note) updatedItem.note = selection.note;
      return updatedItem;
    });

    const updatedTab: OpenTab = { ...target, updatedAt: now, items: nextItems };
    if (useCloud) {
      void upsertOpenTabDoc(updatedTab).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
    } else {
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
    const now = new Date().toISOString();
    const safeQty = Math.max(0, Math.floor(nextQty));
    const nextItems =
      safeQty === 0
        ? target.items.filter((i, idx) => !matchesTabItemKey(i, idx, itemKey))
        : target.items.map((i, idx) =>
            matchesTabItemKey(i, idx, itemKey) ? { ...i, cantidad: safeQty } : i,
          );
    const updated: OpenTab = { ...target, updatedAt: now, items: nextItems };

    if (useCloud) {
      void upsertOpenTabDoc(updated).catch(() => {
        showToast('No se pudo guardar la cuenta.', 'danger');
      });
      showToast(safeQty === 0 ? 'Producto quitado.' : 'Cantidad actualizada.', 'success', () => {
        void upsertOpenTabDoc({ ...target, updatedAt: new Date().toISOString() }).catch(() => {
          showToast('No se pudo guardar la cuenta.', 'danger');
        });
        showToast('Cambio deshecho.', 'neutral');
      });
    } else {
      const prevOpenTabs = localState.openTabs;
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
      showToast(safeQty === 0 ? 'Producto quitado.' : 'Cantidad actualizada.', 'success', () => {
        setLocalState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          openTabs: prevOpenTabs,
        }));
        showToast('Cambio deshecho.', 'neutral');
      });
    }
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

  const handleCreateTabAndOpen = (name: string) => {
    handleCreateTab(name);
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
      if (live && live.available === false) continue;
      const extrasSum = (rItem.extras ?? []).reduce((s, e) => s + e.priceUsd, 0);
      const freshName = live ? live.nombre : rItem.nombre;
      const freshPrice = live ? round2(live.precioUsd + extrasSum) : rItem.precioUsd;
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
          };
          continue;
        }
      }
      merged.push({
        ...dItem,
        lineId: dItem.lineId ?? generateId('line'),
        prepStatus: 'pending',
        orderedAt: now,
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
      for (const [prodId, inc] of usageBump.entries()) {
        void incrementProductUsageDoc(prodId, inc).catch(() => undefined);
      }
      if (addedUnits > 0) {
        showToast(`Ronda confirmada (+${addedUnits} uds).`, 'success', () => {
          void upsertOpenTabDoc({ ...target, updatedAt: new Date().toISOString() }).catch(() => {
            showToast('No se pudo guardar la cuenta.', 'danger');
          });
          showToast('Ronda deshecha.', 'neutral');
        });
      }
    } else {
      const prevOpenTabs = localState.openTabs;
      const prevProducts = localState.products;
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) => {
          const inc = usageBump.get(p.id);
          return inc ? { ...p, usageCount: p.usageCount + inc } : p;
        }),
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updatedTab : t)),
      }));
      if (addedUnits > 0) {
        showToast(`Ronda confirmada (+${addedUnits} uds).`, 'success', () => {
          setLocalState((prev) => ({
            ...prev,
            updatedAt: new Date().toISOString(),
            openTabs: prevOpenTabs,
            products: prevProducts,
          }));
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
  const handleUpdateItemPrepStatus = (tabId: string, lineKey: string, nextStatus: PrepStatus) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const now = new Date().toISOString();
    const updated: OpenTab = {
      ...target,
      updatedAt: now,
      items: target.items.map((item, idx) =>
        matchesTabItemKey(item, idx, lineKey) ? { ...item, prepStatus: nextStatus } : item,
      ),
    };
    if (useCloud) {
      void updateOpenTabItemsDoc(tabId, updated.items, now).catch(() => {
        showToast('No se pudo actualizar el estado.', 'danger');
      });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
    }
  };

  const handleCancelPendingItem = (tabId: string, lineKey: string) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const now = new Date().toISOString();
    const updated: OpenTab = {
      ...target,
      updatedAt: now,
      items: target.items.filter((item, idx) => !matchesTabItemKey(item, idx, lineKey)),
    };
    if (useCloud) {
      void updateOpenTabItemsDoc(tabId, updated.items, now).catch(() => {
        showToast('No se pudo cancelar el pedido.', 'danger');
      });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
    }
    showToast('Pedido cancelado antes de preparar.', 'neutral');
  };

  const handleReportItemWaste = (tab: OpenTab, item: TabItem, lineKey: string) => {
    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = getBusinessDayKey(now, settings.shiftCutoffHour);

    // 1. Remove item from open tab
    const updatedTab: OpenTab = {
      ...tab,
      updatedAt: nowIso,
      items: tab.items.filter((i, idx) => !matchesTabItemKey(i, idx, lineKey)),
    };

    // 2. Deduct stock for ruined/returned item (plus mixer deductions if any)
    const deductions = new Map<string, number>();
    deductions.set(item.productId, (deductions.get(item.productId) ?? 0) + item.cantidad);
    for (const md of item.mixerDeductions ?? []) {
      deductions.set(md.productId, (deductions.get(md.productId) ?? 0) + md.qty * item.cantidad);
    }

    const log: WasteLog = {
      id: generateId('waste'),
      dayKey,
      area: item.station === 'cocina' ? 'cocina' : 'barra',
      source: 'cuenta',
      tabName: tab.nombre,
      itemName: item.nombre,
      quantity: item.cantidad,
      unit: 'uds',
      reason: 'Devuelto / dañado',
      note: buildTabItemNoteSummary(item),
      valueUsd: round2(item.precioUsd * item.cantidad),
      reportedByUid: actorUid,
      reportedByName: actorName,
      createdAt: nowIso,
    };

    if (useCloud) {
      void updateOpenTabItemsDoc(tab.id, updatedTab.items, nowIso).catch(() => {
        showToast('No se pudo quitar el producto de la cuenta.', 'danger');
      });
      void saveWasteLogDoc(log).catch(() => {
        showToast('No se pudo registrar la merma.', 'danger');
      });
      const txItems: Array<{ productId: string; sold: number }> = [];
      for (const [prodId, qty] of deductions.entries()) {
        const prod = products.find((p) => p.id === prodId);
        if (!prod) continue;
        const canAdjustProd =
          permissions.isAdmin ||
          permissions.canCharge ||
          (permissions.canCocinero && prod.station === 'cocina') ||
          (permissions.canBartender && prod.station !== 'cocina');
        if (canAdjustProd) {
          txItems.push({ productId: prod.id, sold: qty });
        }
      }
      if (txItems.length > 0) {
        void decrementProductsStockTx(txItems).catch(() => undefined);
      }
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        openTabs: prev.openTabs.map((t) => (t.id === tab.id ? updatedTab : t)),
        products: prev.products.map((p) => {
          const dec = deductions.get(p.id);
          return dec ? { ...p, stock: Math.max(0, p.stock - dec) } : p;
        }),
      }));
      setLocalWasteLogs((prev) => [log, ...prev]);
    }

    showToast(`Merma registrada: ${item.cantidad}× ${item.nombre}.`, 'warn');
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
    handleSplitTabItems,
    handleUpdateItemPrepStatus,
    handleCancelPendingItem,
    handleReportItemWaste,
  };
}
