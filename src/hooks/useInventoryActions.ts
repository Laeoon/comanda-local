import type { Dispatch, SetStateAction } from 'react';
import {
  adjustProductsStockTx,
  adjustProductStockTx,
  adjustStockItemsTx,
  applyCatalogAndStockUpgradeBatch,
  deleteProductDoc,
  deleteStockItemDoc,
  saveBossInboxItemDoc,
  saveInternalConsumptionDoc,
  saveWasteLogDoc,
  setProductAvailabilityDoc,
  setProductsAvailabilityBatch,
  updateBossInboxStatusDoc,
  updateProductOptionGroupsDoc,
  updateProductsPublicMenuBatch,
  updateProductStockDoc,
  upsertOpenTabDoc,
  upsertProductDoc,
  upsertStockItemDoc,
  type PublicMenuProductPatch,
} from '../firebase/db.ts';
import { buildV2CatalogAndStockUpgrade } from '../data/starterStock.ts';
import type {
  AppState,
  BossInboxItem,
  InboxArea,
  InboxStatus,
  InternalConsumption,
  InternalConsumptionCategory,
  OpenTab,
  Product,
  ProductOptionGroup,
  StockItem,
  WasteLog,
} from '../types.ts';
import { generateId, getBusinessDayKey, round2 } from '../utils/format.ts';
import type { ShowToastFn } from './actionTypes.ts';

interface UseInventoryActionsParams {
  useCloud: boolean;
  actorUid: string;
  actorName: string;
  shiftCutoffHour: number;
  products: Product[];
  openTabs: OpenTab[];
  stockItems: StockItem[];
  setLocalState: Dispatch<SetStateAction<AppState>>;
  setLocalStockItems: Dispatch<SetStateAction<StockItem[]>>;
  setLocalWasteLogs: Dispatch<SetStateAction<WasteLog[]>>;
  setLocalInternalConsumption: Dispatch<SetStateAction<InternalConsumption[]>>;
  setLocalBossInbox: Dispatch<SetStateAction<BossInboxItem[]>>;
  showToast: ShowToastFn;
}

export function useInventoryActions({
  useCloud,
  actorUid,
  actorName,
  shiftCutoffHour,
  products,
  openTabs,
  stockItems,
  setLocalState,
  setLocalStockItems,
  setLocalWasteLogs,
  setLocalInternalConsumption,
  setLocalBossInbox,
  showToast,
}: UseInventoryActionsParams) {
  // --- Inventory CRUD (Menu Products + Role-Scoped StockItems + Waste + Internal) ---
  const handleAddProduct = (data: Omit<Product, 'id' | 'usageCount'>) => {
    const now = new Date().toISOString();
    const nextProduct: Product = {
      ...data,
      id: generateId('prod'),
      usageCount: 0,
      available: data.available ?? true,
    };
    if (useCloud) {
      void upsertProductDoc(nextProduct)
        .then(() => showToast(`Producto "${data.nombre}" creado.`, 'success'))
        .catch(() => showToast('No se pudo crear el producto.', 'danger'));
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: [nextProduct, ...prev.products],
      }));
      showToast(`Producto "${data.nombre}" creado.`, 'success');
    }
  };

  const handleUpdateProduct = (id: string, data: Omit<Product, 'id' | 'usageCount'>) => {
    const now = new Date().toISOString();
    const existing = products.find((p) => p.id === id);
    if (!existing) return;
    const updatedProduct: Product = { ...existing, ...data };
    if (useCloud) {
      void upsertProductDoc(updatedProduct)
        .then(() => {
          // Keep open tabs / station queues in sync when a product is renamed or repriced
          for (const tab of openTabs) {
            const hasMatch =
              tab.items.some((i) => i.productId === id) ||
              Boolean(tab.draftItems?.some((i) => i.productId === id));
            if (!hasMatch) continue;
            const syncedTab: OpenTab = {
              ...tab,
              updatedAt: now,
              items: tab.items.map((item) =>
                item.productId === id
                  ? { ...item, nombre: data.nombre, precioUsd: data.precioUsd }
                  : item,
              ),
              ...(tab.draftItems
                ? {
                    draftItems: tab.draftItems.map((item) =>
                      item.productId === id
                        ? { ...item, nombre: data.nombre, precioUsd: data.precioUsd }
                        : item,
                    ),
                  }
                : {}),
            };
            void upsertOpenTabDoc(syncedTab).catch(() => undefined);
          }
        })
        .catch(() => {
          showToast('No se pudo actualizar el producto.', 'danger');
        });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) => (p.id === id ? updatedProduct : p)),
        openTabs: prev.openTabs.map((tab) => ({
          ...tab,
          items: tab.items.map((item) =>
            item.productId === id
              ? { ...item, nombre: data.nombre, precioUsd: data.precioUsd }
              : item,
          ),
          ...(tab.draftItems
            ? {
                draftItems: tab.draftItems.map((item) =>
                  item.productId === id
                    ? { ...item, nombre: data.nombre, precioUsd: data.precioUsd }
                    : item,
                ),
              }
            : {}),
        })),
      }));
    }
    showToast(`"${data.nombre}" actualizado.`, 'success');
  };

  const handleDeleteProduct = (id: string) => {
    if (useCloud) {
      void deleteProductDoc(id)
        .then(() => showToast('Producto eliminado del inventario.', 'neutral'))
        .catch(() => showToast('No se pudo eliminar el producto.', 'danger'));
    } else {
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.filter((p) => p.id !== id),
      }));
      showToast('Producto eliminado del inventario.', 'neutral');
    }
  };

  const handleAdjustStock = (id: string, delta: number) => {
    const existing = products.find((p) => p.id === id);
    if (!existing) return;
    if (useCloud) {
      void adjustProductStockTx(existing.id, delta).catch(() => {
        showToast('No se pudo ajustar el stock.', 'danger');
      });
    } else {
      const nextStock = Math.max(0, existing.stock + delta);
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) => (p.id === id ? { ...p, stock: nextStock } : p)),
      }));
    }
  };

  const handleSetStock = (id: string, stock: number) => {
    const existing = products.find((p) => p.id === id);
    if (!existing) return;
    const nextStock = Math.max(0, Math.floor(stock));
    if (useCloud) {
      void updateProductStockDoc(existing.id, nextStock).catch(() => {
        showToast('No se pudo actualizar el stock.', 'danger');
      });
    } else {
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) => (p.id === id ? { ...p, stock: nextStock } : p)),
      }));
    }
  };

  const handleToggleProductAvailable = (productId: string) => {
    const existing = products.find((p) => p.id === productId);
    if (!existing) return;
    const nextAvail = existing.available === false ? true : false;
    if (useCloud) {
      void setProductAvailabilityDoc(productId, nextAvail)
        .then(() => {
          showToast(
            nextAvail ? `${existing.nombre} activado.` : `${existing.nombre} marcado en OFF.`,
            nextAvail ? 'success' : 'warn',
          );
        })
        .catch(() => {
          showToast('No se pudo cambiar la disponibilidad.', 'danger');
        });
    } else {
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) =>
          p.id === productId ? { ...p, available: nextAvail } : p,
        ),
      }));
      showToast(
        nextAvail ? `${existing.nombre} activado.` : `${existing.nombre} marcado en OFF.`,
        nextAvail ? 'success' : 'warn',
      );
    }
  };

  const handleActivateAllProducts = (productIds: string[]) => {
    if (productIds.length === 0) return;
    const idSet = new Set(productIds);
    if (useCloud) {
      void setProductsAvailabilityBatch(productIds, true)
        .then(() => {
          showToast(
            productIds.length === 1
              ? '1 producto activado.'
              : `${productIds.length} productos activados.`,
            'success',
          );
        })
        .catch(() => {
          showToast('No se pudieron activar los productos.', 'danger');
        });
    } else {
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) => (idSet.has(p.id) ? { ...p, available: true } : p)),
      }));
      showToast(
        productIds.length === 1
          ? '1 producto activado.'
          : `${productIds.length} productos activados.`,
        'success',
      );
    }
  };

  const handleSaveStockItem = (item: StockItem) => {
    if (useCloud) {
      void upsertStockItemDoc(item).catch(() => {
        showToast('No se pudo guardar el insumo.', 'danger');
      });
    } else {
      setLocalStockItems((prev) => {
        const exists = prev.some((s) => s.id === item.id);
        return exists ? prev.map((s) => (s.id === item.id ? item : s)) : [item, ...prev];
      });
    }
  };

  const handleDeleteStockItem = (itemId: string) => {
    if (useCloud) {
      void deleteStockItemDoc(itemId).catch(() => {
        showToast('No se pudo eliminar el insumo.', 'danger');
      });
    } else {
      setLocalStockItems((prev) => prev.filter((s) => s.id !== itemId));
    }
    showToast('Insumo eliminado.', 'neutral');
  };

  const handleLogWaste = (payload: {
    area: 'barra' | 'cocina' | 'empaques';
    itemName: string;
    quantity: number;
    unit: string;
    reason: string;
    note?: string;
    stockItemId?: string;
    productId?: string;
  }) => {
    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = getBusinessDayKey(now, shiftCutoffHour);

    let valueUsd = 0;
    if (payload.productId) {
      const prod = products.find((p) => p.id === payload.productId);
      if (prod) {
        valueUsd = round2(prod.precioUsd * payload.quantity);
        if (useCloud) {
          void adjustProductsStockTx([
            { productId: prod.id, delta: -payload.quantity },
          ]).catch(() => {
            showToast('No se pudo descontar el stock del producto.', 'danger');
          });
        } else {
          handleAdjustStock(prod.id, -payload.quantity);
        }
      }
    } else if (payload.stockItemId) {
      const st = stockItems.find((s) => s.id === payload.stockItemId);
      if (st) {
        if (useCloud) {
          void adjustStockItemsTx([
            { stockItemId: st.id, delta: -payload.quantity },
          ]).catch(() => {
            showToast('No se pudo descontar el insumo.', 'danger');
          });
        } else {
          setLocalStockItems((prev) =>
            prev.map((item) =>
              item.id === st.id
                ? {
                    ...item,
                    stock: Math.max(0, round2(item.stock - payload.quantity)),
                    updatedAt: nowIso,
                  }
                : item,
            ),
          );
        }
      }
    }

    const log: WasteLog = {
      id: generateId('waste'),
      dayKey,
      area: payload.area,
      source: 'interno',
      itemName: payload.itemName,
      quantity: payload.quantity,
      unit: payload.unit,
      reason: payload.reason,
      note: payload.note,
      valueUsd,
      reportedByUid: actorUid,
      reportedByName: actorName,
      createdAt: nowIso,
    };

    if (useCloud) {
      void saveWasteLogDoc(log).catch(() => {
        showToast('No se pudo registrar la merma.', 'danger');
      });
    } else {
      setLocalWasteLogs((prev) => [log, ...prev]);
    }
    showToast(`Merma registrada: ${payload.quantity} ${payload.itemName}.`, 'warn');
  };

  const handleLogInternalConsumption = (payload: {
    category: InternalConsumptionCategory;
    itemName: string;
    quantity: number;
    note?: string;
    stockItemId?: string;
    productId?: string;
  }) => {
    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = getBusinessDayKey(now, shiftCutoffHour);

    let valueUsd = 0;
    if (payload.productId) {
      const prod = products.find((p) => p.id === payload.productId);
      if (prod) {
        valueUsd = round2(prod.precioUsd * payload.quantity);
        if (useCloud) {
          void adjustProductsStockTx([
            { productId: prod.id, delta: -payload.quantity },
          ]).catch(() => {
            showToast('No se pudo descontar el stock del producto.', 'danger');
          });
        } else {
          handleAdjustStock(prod.id, -payload.quantity);
        }
      }
    } else if (payload.stockItemId) {
      const st = stockItems.find((s) => s.id === payload.stockItemId);
      if (st) {
        if (useCloud) {
          void adjustStockItemsTx([
            { stockItemId: st.id, delta: -payload.quantity },
          ]).catch(() => {
            showToast('No se pudo descontar el insumo.', 'danger');
          });
        } else {
          setLocalStockItems((prev) =>
            prev.map((item) =>
              item.id === st.id
                ? {
                    ...item,
                    stock: Math.max(0, round2(item.stock - payload.quantity)),
                    updatedAt: nowIso,
                  }
                : item,
            ),
          );
        }
      }
    }

    const record: InternalConsumption = {
      id: generateId('cons'),
      dayKey,
      category: payload.category,
      itemName: payload.itemName,
      quantity: payload.quantity,
      note: payload.note,
      valueUsd,
      recordedByUid: actorUid,
      recordedByName: actorName,
      createdAt: nowIso,
    };

    if (useCloud) {
      void saveInternalConsumptionDoc(record).catch(() => {
        showToast('No se pudo guardar el consumo interno.', 'danger');
      });
    } else {
      setLocalInternalConsumption((prev) => [record, ...prev]);
    }
    showToast(`Consumo interno registrado: ${payload.itemName}.`, 'success');
  };

  // --- Boss Inbox ---
  const handleSendBossRequest = (payload: {
    fromArea: InboxArea;
    title: string;
    note?: string;
    urgency: 'normal' | 'urgente';
  }) => {
    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = getBusinessDayKey(now, shiftCutoffHour);
    const item: BossInboxItem = {
      id: generateId('req'),
      dayKey,
      fromUid: actorUid,
      fromName: actorName,
      fromArea: payload.fromArea,
      title: payload.title,
      note: payload.note,
      urgency: payload.urgency,
      status: 'open',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (useCloud) {
      void saveBossInboxItemDoc(item).catch(() => {
        showToast('No se pudo enviar la solicitud.', 'danger');
      });
    } else {
      setLocalBossInbox((prev) => [item, ...prev]);
    }
    showToast('Solicitud enviada a la bandeja del Jefe.', 'success');
  };

  const handleUpdateBossInboxStatus = (item: BossInboxItem, status: InboxStatus) => {
    if (useCloud) {
      void updateBossInboxStatusDoc(item, status).catch(() => {
        showToast('No se pudo actualizar la solicitud.', 'danger');
      });
    } else {
      const nowIso = new Date().toISOString();
      setLocalBossInbox((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, status, updatedAt: nowIso } : i)),
      );
    }
  };

  const handleUpdateProductOptionGroups = (
    productId: string,
    optionGroups: ProductOptionGroup[],
  ) => {
    const nowIso = new Date().toISOString();
    if (useCloud) {
      void updateProductOptionGroupsDoc(productId, optionGroups)
        .then(() => showToast('Opciones del producto guardadas.', 'success'))
        .catch(() => showToast('No se pudieron guardar las opciones.', 'danger'));
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        products: prev.products.map((p) => (p.id === productId ? { ...p, optionGroups } : p)),
      }));
      showToast('Opciones del producto guardadas.', 'success');
    }
  };

  const handleSyncV2CatalogAndStarterStock = () => {
    const nowIso = new Date().toISOString();
    const upgrade = buildV2CatalogAndStockUpgrade(products, stockItems, nowIso);
    if (!upgrade.hasPendingUpgrade) {
      showToast('Tobos e insumos base ya están al día.', 'success');
      return;
    }

    const doneMsg = `Actualizado: ${upgrade.summary.toboCreatedOrUpdated} tobos, ${upgrade.summary.optionGroupsUpdated} platos con opciones y ${upgrade.summary.stockItemsCreated} insumos base.`;

    if (useCloud) {
      void applyCatalogAndStockUpgradeBatch(
        upgrade.productsToUpsert,
        upgrade.stockItemsToCreate,
      )
        .then(() => showToast(doneMsg, 'success'))
        .catch(() => showToast('No se pudo actualizar el catálogo e insumos.', 'danger'));
    } else {
      const upsertMap = new Map(upgrade.productsToUpsert.map((p) => [p.id, p]));
      const existingIds = new Set(products.map((p) => p.id));
      const brandNewProducts = upgrade.productsToUpsert.filter((p) => !existingIds.has(p.id));
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        products: [
          ...prev.products.map((p) => upsertMap.get(p.id) ?? p),
          ...brandNewProducts,
        ],
      }));
      if (upgrade.stockItemsToCreate.length > 0) {
        setLocalStockItems((prev) => [...prev, ...upgrade.stockItemsToCreate]);
      }
      showToast(doneMsg, 'success');
    }
  };

  const handleUpdatePublicMenuBatch = (
    patches: PublicMenuProductPatch[],
    feedbackMessage?: string,
  ) => {
    if (patches.length === 0) return;
    const nowIso = new Date().toISOString();
    if (useCloud) {
      void updateProductsPublicMenuBatch(patches)
        .then(() => {
          if (feedbackMessage) showToast(feedbackMessage, 'success');
        })
        .catch(() => {
          showToast('No se pudo actualizar el menú QR.', 'danger');
        });
    } else {
      const patchMap = new Map(patches.map((patch) => [patch.id, patch]));
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        products: prev.products.map((p) => {
          const patch = patchMap.get(p.id);
          if (!patch) return p;
          const nextDesc =
            typeof patch.description === 'string'
              ? patch.description.trim().slice(0, 200) || undefined
              : p.description;
          const nextOrder =
            typeof patch.sortOrder === 'number' && Number.isFinite(patch.sortOrder)
              ? Math.max(0, Math.min(9999, Math.floor(patch.sortOrder)))
              : p.sortOrder;
          return {
            ...p,
            ...(typeof patch.showInPublicMenu === 'boolean'
              ? { showInPublicMenu: patch.showInPublicMenu }
              : {}),
            description: nextDesc,
            sortOrder: nextOrder,
          };
        }),
      }));
      if (feedbackMessage) showToast(feedbackMessage, 'success');
    }
  };

  return {
    handleAddProduct,
    handleUpdateProduct,
    handleUpdateProductOptionGroups,
    handleUpdatePublicMenuBatch,
    handleDeleteProduct,
    handleAdjustStock,
    handleSetStock,
    handleToggleProductAvailable,
    handleActivateAllProducts,
    handleSaveStockItem,
    handleDeleteStockItem,
    handleLogWaste,
    handleLogInternalConsumption,
    handleSendBossRequest,
    handleUpdateBossInboxStatus,
    handleSyncV2CatalogAndStarterStock,
  };
}
