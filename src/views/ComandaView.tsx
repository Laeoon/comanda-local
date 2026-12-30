import { useMemo, useState } from 'react';
import { BottomSheet } from '../components/BottomSheet';
import { ItemModifierSheet, type ModifiedOrderSelection } from '../components/ItemModifierSheet';
import { ToboDeliverySheet } from '../components/ToboDeliverySheet';
import type { PendingReceiptUpload } from '../components/PaymentCollector';
import { getEffectiveProductAvailability } from '../data/inventory.ts';
import { computeOptionPriceDeltaUsd, TOBO_12_BEER_IDS } from '../data/options.ts';
import { canWaiterAddProductAfterFirstRound } from '../types.ts';
import type {
  InternalConsumptionCategory,
  OpenTab,
  OrderKind,
  PaymentAllocation,
  PaymentChannelConfig,
  PaymentChannelId,
  Product,
  StockItem,
  TabItem,
  TabServiceType,
  ToboRoundBeer,
} from '../types.ts';
import { normalizeText, round2, usdToBs } from '../utils/format.ts';
import { ComandaCatalogColumn } from './comanda/ComandaCatalogColumn';
import { ComandaCheckoutSheet } from './comanda/ComandaCheckoutSheet';
import type { ModifyingTarget } from './comanda/comandaHelpers';
import { ComandaStickyBar } from './comanda/ComandaStickyBar';
import { ComandaTicketColumn } from './comanda/ComandaTicketColumn';
import { SplitTabForm } from './comanda/SplitTabForm';

interface ComandaViewProps {
  businessName: string;
  products: Product[];
  stockItems?: StockItem[];
  openTabs: OpenTab[];
  activeTabId: string | null;
  bcvRate: number;
  paymentChannels: PaymentChannelConfig[];
  canCharge?: boolean;
  isPureWaiter?: boolean;
  canToggleProducts?: boolean;
  offProductsCount?: number;
  onOpenAvailability?: () => void;
  defaultDeliveryFeeUsd?: number;
  onGoToMesas: () => void;
  onOpenDetailedSale: () => void;
  onNotify: (message: string, tone?: 'success' | 'warn' | 'danger' | 'neutral') => void;
  onSelectTab: (tabId: string) => void;
  onCreateTab: (name: string, options?: { kind?: OrderKind }) => void;
  onRenameTab: (tabId: string, newName: string) => void;
  onDeleteTab: (tabId: string) => void;
  onAddProductToDraft: (product: Product) => void;
  onAddModifiedProductToDraft?: (product: Product, selection: ModifiedOrderSelection) => void;
  onAddProductDirect?: (product: Product) => void;
  onAddModifiedProductDirect?: (product: Product, selection: ModifiedOrderSelection) => void;
  onUpdateLineModifiers?: (
    tabId: string,
    lineKey: string,
    product: Product,
    selection: ModifiedOrderSelection,
  ) => void;
  onQuickDecrementProduct?: (tabId: string, productId: string) => void;
  onUpdateTabService?: (tabId: string, serviceType: TabServiceType, deliveryFeeUsd?: number) => void;
  onUpdateDraftQty: (tabId: string, productId: string, delta: number) => void;
  onDiscardDraft: (tabId: string) => void;
  onRepeatLastRound: (tabId: string) => void;
  onCommitDraftRound: (tabId: string) => void;
  onSetConfirmedItemQty: (tabId: string, lineKey: string, nextQty: number) => void;
  onReportItemWaste?: (
    tab: OpenTab,
    item: TabItem,
    lineKey: string,
    options?: {
      reason?: string;
      quantity?: number;
      note?: string;
      fromStation?: 'cocina' | 'barra';
    },
  ) => void;
  onAddToboToTab?: (product: Product, initialBeers: ToboRoundBeer[]) => void;
  onDeliverToboRoundOnTab?: (tabId: string, lineKey: string, beers: ToboRoundBeer[]) => void;
  onSplitTabItems: (
    fromTabId: string,
    moves: ReadonlyArray<{ lineKey: string; quantity: number }>,
    target: { kind: 'existing'; tabId: string } | { kind: 'new'; name: string },
  ) => void;
  onCloseTabPaid: (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ) => Promise<boolean> | boolean | void;
  onCloseTabAsDebt: (tabId: string, debtNote: string) => Promise<boolean> | boolean | void;
  allowInternalCourtesy?: boolean;
  onCloseTabAsInternalCourtesy?: (
    tabId: string,
    category: InternalConsumptionCategory,
    note: string,
  ) => Promise<boolean> | boolean | void;
  onPartialPayTab?: (
    tabId: string,
    moves: ReadonlyArray<{ lineKey: string; quantity: number }>,
    payerName: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ) => Promise<boolean> | boolean | void;
}

const QUICK_TAB_PRESETS = [
  'Mesa 1',
  'Mesa 2',
  'Mesa 3',
  'Mesa 4',
  'Barra',
  'Detallado',
  'Consumo Jefe',
  'Cortesía',
  'Para llevar',
];

export function ComandaView({
  businessName,
  products,
  stockItems = [],
  openTabs,
  activeTabId,
  bcvRate,
  paymentChannels,
  canCharge = true,
  isPureWaiter = false,
  canToggleProducts = false,
  offProductsCount = 0,
  onOpenAvailability,
  defaultDeliveryFeeUsd = 2,
  onGoToMesas,
  onOpenDetailedSale,
  onNotify,
  onSelectTab,
  onCreateTab,
  onRenameTab,
  onDeleteTab,
  onAddProductToDraft,
  onAddModifiedProductToDraft,
  onAddProductDirect,
  onAddModifiedProductDirect,
  onUpdateLineModifiers,
  onQuickDecrementProduct,
  onUpdateTabService,
  onUpdateDraftQty,
  onDiscardDraft,
  onRepeatLastRound,
  onCommitDraftRound,
  onSetConfirmedItemQty,
  onReportItemWaste,
  onAddToboToTab,
  onDeliverToboRoundOnTab,
  onSplitTabItems,
  onCloseTabPaid,
  onCloseTabAsDebt,
  allowInternalCourtesy = false,
  onCloseTabAsInternalCourtesy,
  onPartialPayTab,
}: ComandaViewProps) {
  const [quickCategory, setQuickCategory] = useState<string>('__top__');
  const [modifyingTarget, setModifyingTarget] = useState<ModifyingTarget | null>(null);

  // Modals / Bottom sheets
  const [newTabOpen, setNewTabOpen] = useState(false);
  const [newTabName, setNewTabName] = useState('');
  const [newTabInternal, setNewTabInternal] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [splitSheetState, setSplitSheetState] = useState<{
    open: boolean;
    preselectLineKey?: string;
  }>({ open: false });
  const [toboModal, setToboModal] = useState<
    | { mode: 'add'; product: Product }
    | { mode: 'deliver'; tabId: string; item: TabItem; lineKey: string }
    | null
  >(null);

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      map.set(p.id, p);
    }
    return map;
  }, [products]);

  const activeTab = useMemo(
    () => (activeTabId ? (openTabs.find((t) => t.id === activeTabId) ?? null) : null),
    [openTabs, activeTabId],
  );
  const waiterLockedAfterFirstRound = Boolean(
    isPureWaiter && activeTab && activeTab.items.length > 0,
  );

  // Quantity of each product across all open tabs (confirmed + staged rounds)
  const reservedAcrossTabs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tab of openTabs) {
      for (const item of tab.items) {
        counts.set(item.productId, (counts.get(item.productId) ?? 0) + item.cantidad);
      }
      for (const dItem of tab.draftItems ?? []) {
        counts.set(dItem.productId, (counts.get(dItem.productId) ?? 0) + dItem.cantidad);
      }
    }
    return counts;
  }, [openTabs]);

  // Draft round lines (staged before adding to confirmed account)
  const draftLines = useMemo(() => {
    if (!activeTab) return [];
    const confirmedMap = new Map<string, number>();
    for (const i of activeTab.items) {
      confirmedMap.set(i.productId, (confirmedMap.get(i.productId) ?? 0) + i.cantidad);
    }
    return (activeTab.draftItems ?? []).map((item, idx) => {
      const product = productMap.get(item.productId);
      const extrasSum = (item.extras ?? []).reduce((s, e) => s + e.priceUsd, 0);
      const optionsDelta = computeOptionPriceDeltaUsd(item.selectedOptions);
      const unitUsd = product ? round2(product.precioUsd + extrasSum + optionsDelta) : item.precioUsd;
      const nombre = product ? product.nombre : item.nombre;
      const subtotalUsd = round2(unitUsd * item.cantidad);
      const subtotalBs = usdToBs(subtotalUsd, bcvRate);
      const availableStock = product ? product.stock : 0;
      const alreadyConfirmed = confirmedMap.get(item.productId) ?? 0;
      const totalReserved = reservedAcrossTabs.get(item.productId) ?? item.cantidad;
      const exceedsStock = product ? totalReserved > product.stock : false;
      const lineKey = item.lineId ?? `${item.productId}_${idx}`;
      return {
        ...item,
        lineKey,
        nombre,
        unitUsd,
        subtotalUsd,
        subtotalBs,
        availableStock,
        alreadyConfirmed,
        exceedsStock,
      };
    });
  }, [activeTab, productMap, bcvRate, reservedAcrossTabs]);

  const draftUnits = useMemo(
    () => draftLines.reduce((sum, l) => sum + l.cantidad, 0),
    [draftLines],
  );

  // Confirmed lines already in account
  const confirmedLines = useMemo(() => {
    if (!activeTab) return [];
    return activeTab.items.map((item, idx) => {
      const product = productMap.get(item.productId);
      const extrasSum = (item.extras ?? []).reduce((s, e) => s + e.priceUsd, 0);
      const optionsDelta = computeOptionPriceDeltaUsd(item.selectedOptions);
      const unitUsd = product ? round2(product.precioUsd + extrasSum + optionsDelta) : item.precioUsd;
      const nombre = product ? product.nombre : item.nombre;
      const subtotalUsd = round2(unitUsd * item.cantidad);
      const subtotalBs = usdToBs(subtotalUsd, bcvRate);
      const availableStock = product ? product.stock : 0;
      const totalReserved = reservedAcrossTabs.get(item.productId) ?? item.cantidad;
      const exceedsOwnStock = product ? item.cantidad > product.stock : false;
      const exceedsCombinedStock = product ? totalReserved > product.stock : false;
      const lineKey = item.lineId ?? `${item.productId}_${idx}`;
      return {
        ...item,
        lineKey,
        nombre,
        unitUsd,
        subtotalUsd,
        subtotalBs,
        availableStock,
        totalReserved,
        exceedsOwnStock,
        exceedsCombinedStock,
      };
    });
  }, [activeTab, productMap, bcvRate, reservedAcrossTabs]);

  const deliveryFeeUsd =
    activeTab?.serviceType === 'delivery' ? round2(activeTab.deliveryFeeUsd ?? 0) : 0;

  const tabTotalUsd = useMemo(
    () =>
      round2(
        confirmedLines.reduce((sum, line) => sum + line.subtotalUsd, 0) + deliveryFeeUsd,
      ),
    [confirmedLines, deliveryFeeUsd],
  );
  const tabTotalBs = useMemo(() => usdToBs(tabTotalUsd, bcvRate), [tabTotalUsd, bcvRate]);

  const handlePickProduct = (product: Product) => {
    const avail = getEffectiveProductAvailability(product, stockItems);
    if (!avail.available) {
      onNotify(
        avail.blockedByStockNames.length > 0
          ? `${product.nombre} agotado (${avail.blockedByStockNames[0]} OFF).`
          : `${product.nombre} no está disponible.`,
        'warn',
      );
      return;
    }
    if (!activeTab) {
      onNotify('Selecciona o crea una cuenta primero.', 'warn');
      return;
    }
    if (waiterLockedAfterFirstRound && !canWaiterAddProductAfterFirstRound(product)) {
      onNotify('Tras el primer pedido, solo Caja agrega comida o tragos.', 'warn');
      return;
    }
    if (product.isTobo && onAddToboToTab) {
      setToboModal({ mode: 'add', product });
      return;
    }
    if (product.optionGroups && product.optionGroups.length > 0) {
      setModifyingTarget({ mode: 'add', product });
      return;
    }
    if (onAddProductDirect) {
      onAddProductDirect(product);
      return;
    }
    onAddProductToDraft(product);
  };

  const stockWarningsCount = useMemo(() => {
    const warnedIds = new Set<string>();
    for (const l of confirmedLines) {
      if (l.exceedsOwnStock || l.exceedsCombinedStock) warnedIds.add(l.productId);
    }
    for (const d of draftLines) {
      if (d.exceedsStock) warnedIds.add(d.productId);
    }
    return warnedIds.size;
  }, [confirmedLines, draftLines]);

  const otherOpenTabs = useMemo(
    () => openTabs.filter((t) => t.id !== activeTab?.id),
    [openTabs, activeTab],
  );

  const handleOpenNewTab = () => {
    const existingNames = new Set(openTabs.map((t) => normalizeText(t.nombre)));
    let suggested = 'Mesa 1';
    for (let i = 1; i <= 30; i += 1) {
      const candidate = `Mesa ${i}`;
      if (!existingNames.has(normalizeText(candidate))) {
        suggested = candidate;
        break;
      }
    }
    setNewTabName(suggested);
    setNewTabInternal(false);
    setNewTabOpen(true);
  };

  const handleCreateTabSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTabName.trim();
    if (!cleaned) return;
    const isInternal =
      newTabInternal ||
      normalizeText(cleaned).includes('consumo jefe') ||
      normalizeText(cleaned).includes('cortesia');
    onCreateTab(cleaned, isInternal ? { kind: 'interno' } : undefined);
    setNewTabOpen(false);
    setNewTabName('');
    setNewTabInternal(false);
  };

  const handleOpenRename = () => {
    if (!activeTab) return;
    setRenameValue(activeTab.nombre);
    setRenameOpen(true);
  };

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTab) return;
    const cleaned = renameValue.trim();
    if (!cleaned) return;
    onRenameTab(activeTab.id, cleaned);
    setRenameOpen(false);
  };

  return (
    <>
      {/* Sticky top bar: Back to Mesas (mobile) + Open Tabs Strip + Lazy Autocomplete Search */}
      <ComandaStickyBar
        products={products}
        openTabs={openTabs}
        activeTab={activeTab}
        bcvRate={bcvRate}
        onGoToMesas={onGoToMesas}
        onSelectTab={onSelectTab}
        onQuickCreateTab={onCreateTab}
        onOpenDetailedSale={onOpenDetailedSale}
        onOpenNewTab={handleOpenNewTab}
        onPickProduct={handlePickProduct}
      />

      {/* Main Responsive POS Workspace (1 col mobile | 2 col desktop: Catalog Left, Ticket Right) */}
      <div className="view-section">
        <div className="comanda-workspace">
          {/* Active Ticket Column (Top on Mobile, Sticky Right on Desktop) */}
          <ComandaTicketColumn
            businessName={businessName}
            activeTab={activeTab}
            openTabsCount={openTabs.length}
            productMap={productMap}
            draftLines={draftLines}
            draftUnits={draftUnits}
            confirmedLines={confirmedLines}
            stockWarningsCount={stockWarningsCount}
            tabTotalUsd={tabTotalUsd}
            tabTotalBs={tabTotalBs}
            bcvRate={bcvRate}
            canCharge={canCharge}
            waiterLockedAfterFirstRound={waiterLockedAfterFirstRound}
            defaultDeliveryFeeUsd={defaultDeliveryFeeUsd}
            canUpdateLineModifiers={Boolean(onUpdateLineModifiers)}
            onNotify={onNotify}
            onOpenNewTab={handleOpenNewTab}
            onOpenRename={handleOpenRename}
            onOpenDelete={() => setConfirmDeleteOpen(true)}
            onOpenSplit={(preselectLineKey) =>
              setSplitSheetState(
                preselectLineKey ? { open: true, preselectLineKey } : { open: true },
              )
            }
            onOpenCheckout={() => setCheckoutOpen(true)}
            onEditLineModifiers={(target) => setModifyingTarget(target)}
            onUpdateTabService={onUpdateTabService}
            onUpdateDraftQty={onUpdateDraftQty}
            onDiscardDraft={onDiscardDraft}
            onRepeatLastRound={onRepeatLastRound}
            onCommitDraftRound={onCommitDraftRound}
            onSetConfirmedItemQty={onSetConfirmedItemQty}
            onOpenToboDelivery={
              onDeliverToboRoundOnTab
                ? (tabId, item, lineKey) => setToboModal({ mode: 'deliver', tabId, item, lineKey })
                : undefined
            }
          />

          {/* Catalog Column (Below on Mobile, Full Left POS Grid on Desktop) */}
          {products.length > 0 && (
            <ComandaCatalogColumn
              products={products}
              stockItems={stockItems}
              activeTab={activeTab}
              bcvRate={bcvRate}
              quickCategory={quickCategory}
              onChangeQuickCategory={setQuickCategory}
              canToggleProducts={canToggleProducts}
              waiterLockedAfterFirstRound={waiterLockedAfterFirstRound}
              offProductsCount={offProductsCount}
              onOpenAvailability={onOpenAvailability}
              canAddModified={Boolean(onAddModifiedProductDirect || onAddModifiedProductToDraft)}
              onPickProduct={handlePickProduct}
              onQuickDecrementProduct={
                waiterLockedAfterFirstRound ? undefined : onQuickDecrementProduct
              }
              onOpenModifiers={(product) => {
                if (!activeTab) {
                  onNotify('Selecciona o crea una cuenta primero.', 'warn');
                  return;
                }
                if (waiterLockedAfterFirstRound && !canWaiterAddProductAfterFirstRound(product)) {
                  onNotify('Tras el primer pedido, solo Caja agrega comida o tragos.', 'warn');
                  return;
                }
                setModifyingTarget({ mode: 'add', product });
              }}
            />
          )}
        </div>
      </div>

      {/* Multi-Item Split Account Sheet */}
      <BottomSheet
        open={Boolean(splitSheetState.open && activeTab && confirmedLines.length > 0)}
        title={`Separar · ${activeTab?.nombre ?? ''}`}
        onClose={() => setSplitSheetState({ open: false })}
        id="split-tab-sheet"
      >
        {splitSheetState.open && activeTab && confirmedLines.length > 0 && (
          <SplitTabForm
            key={`${activeTab.id}-${splitSheetState.preselectLineKey ?? 'all'}`}
            lines={confirmedLines}
            otherTabs={otherOpenTabs}
            bcvRate={bcvRate}
            preselectLineKey={splitSheetState.preselectLineKey}
            onCancel={() => setSplitSheetState({ open: false })}
            onConfirmSplit={(moves, target) => {
              onSplitTabItems(activeTab.id, moves, target);
              setSplitSheetState({ open: false });
            }}
          />
        )}
      </BottomSheet>

      {/* New Tab Sheet */}
      <BottomSheet
        open={newTabOpen}
        title="Nueva cuenta"
        onClose={() => setNewTabOpen(false)}
        id="new-tab-sheet"
      >
        <form className="form-stack" onSubmit={handleCreateTabSubmit}>
          <div className="field-group">
            <label className="field-label" htmlFor="new-tab-name-input">
              Mesa o cliente
            </label>
            <input
              id="new-tab-name-input"
              type="text"
              className="field-input"
              value={newTabName}
              onChange={(e) => setNewTabName(e.target.value)}
              placeholder="Ej. Mesa 3, Barra..."
              maxLength={32}
            />
          </div>

          <div className="payment-wrap-chips">
            {QUICK_TAB_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`filter-chip ${newTabName === preset ? 'active' : ''}`}
                onClick={() => {
                  setNewTabName(preset);
                  if (preset === 'Consumo Jefe' || preset === 'Cortesía') {
                    setNewTabInternal(true);
                  }
                }}
              >
                {preset}
              </button>
            ))}
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: '0.88rem',
              fontWeight: 700,
              color: 'var(--text-primary)',
            }}
          >
            <input
              type="checkbox"
              id="comanda-new-tab-internal"
              checked={newTabInternal}
              onChange={(e) => setNewTabInternal(e.target.checked)}
            />
            <span>Consumo interno / Cortesía (Jefe o invitado)</span>
          </label>

          <div className="form-row-2">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setNewTabOpen(false)}
            >
              Cancelar
            </button>
            <button
              type="submit"
              id="btn-confirm-new-tab"
              className="btn btn-primary"
              disabled={!newTabName.trim()}
            >
              Crear
            </button>
          </div>
        </form>
      </BottomSheet>

      {/* Rename Tab Sheet */}
      <BottomSheet
        open={renameOpen}
        title="Renombrar cuenta"
        onClose={() => setRenameOpen(false)}
        id="rename-tab-sheet"
      >
        <form className="form-stack" onSubmit={handleRenameSubmit}>
          <div className="field-group">
            <label className="field-label" htmlFor="rename-tab-input">
              Nombre
            </label>
            <input
              id="rename-tab-input"
              type="text"
              className="field-input"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              maxLength={32}
              autoFocus
            />
          </div>
          <div className="form-row-2">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setRenameOpen(false)}
            >
              Cancelar
            </button>
            <button
              type="submit"
              id="btn-confirm-rename-tab"
              className="btn btn-primary"
              disabled={!renameValue.trim()}
            >
              Guardar
            </button>
          </div>
        </form>
      </BottomSheet>

      {/* Confirm Delete Open Tab Sheet */}
      <BottomSheet
        open={confirmDeleteOpen}
        title="Cancelar cuenta"
        onClose={() => setConfirmDeleteOpen(false)}
        id="delete-tab-sheet"
      >
        <div className="form-stack">
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.94rem' }}>
            ¿Seguro que deseas cancelar <strong>{activeTab?.nombre}</strong>?
          </p>
          <div className="form-row-2">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setConfirmDeleteOpen(false)}
            >
              Volver
            </button>
            <button
              type="button"
              id="btn-confirm-delete-tab"
              className="btn btn-danger-solid"
              onClick={() => {
                if (activeTab) onDeleteTab(activeTab.id);
                setConfirmDeleteOpen(false);
              }}
            >
              Cancelar cuenta
            </button>
          </div>
        </div>
      </BottomSheet>

      {/* Checkout / Close Tab Sheet */}
      <ComandaCheckoutSheet
        open={checkoutOpen}
        activeTab={activeTab}
        confirmedLines={confirmedLines}
        draftLinesCount={draftLines.length}
        draftUnits={draftUnits}
        stockWarningsCount={stockWarningsCount}
        tabTotalUsd={tabTotalUsd}
        tabTotalBs={tabTotalBs}
        bcvRate={bcvRate}
        paymentChannels={paymentChannels}
        onClose={() => setCheckoutOpen(false)}
        onCommitDraftRound={onCommitDraftRound}
        onDiscardDraft={onDiscardDraft}
        onCloseTabPaid={onCloseTabPaid}
        onCloseTabAsDebt={onCloseTabAsDebt}
        allowInternalCourtesy={allowInternalCourtesy}
        onCloseTabAsInternalCourtesy={onCloseTabAsInternalCourtesy}
        onPartialPayTab={onPartialPayTab}
      />

      <ItemModifierSheet
        product={modifyingTarget?.product ?? null}
        products={products}
        stockItems={stockItems}
        bcvRate={bcvRate}
        selectionKey={
          modifyingTarget?.mode === 'edit'
            ? `edit-${modifyingTarget.tabId}-${modifyingTarget.lineKey}`
            : modifyingTarget
              ? `add-${modifyingTarget.product.id}`
              : undefined
        }
        initialSelection={
          modifyingTarget?.mode === 'edit' ? modifyingTarget.initialSelection : undefined
        }
        confirmVerb={modifyingTarget?.mode === 'edit' ? 'Guardar cambios' : 'Agregar a cuenta'}
        onClose={() => setModifyingTarget(null)}
        onConfirm={(prod, selection) => {
          if (modifyingTarget?.mode === 'edit') {
            onUpdateLineModifiers?.(
              modifyingTarget.tabId,
              modifyingTarget.lineKey,
              prod,
              selection,
            );
          } else if (onAddModifiedProductDirect) {
            onAddModifiedProductDirect(prod, selection);
          } else {
            onAddModifiedProductToDraft?.(prod, selection);
          }
        }}
        onReportWaste={
          modifyingTarget?.mode === 'edit' && onReportItemWaste && activeTab
            ? (reason, quantity, note) => {
                const matched = confirmedLines.find(
                  (l) => l.lineKey === modifyingTarget.lineKey,
                );
                if (!matched) return;
                onReportItemWaste(activeTab, matched, modifyingTarget.lineKey, {
                  reason,
                  quantity,
                  note,
                });
              }
            : undefined
        }
      />
      {/* Tobo Mixed / Round-Based Delivery Sheet */}
      <ToboDeliverySheet
        open={Boolean(toboModal)}
        title={
          toboModal?.mode === 'add'
            ? toboModal.product.nombre
            : toboModal?.mode === 'deliver'
              ? `Entregar tanda · ${toboModal.item.nombre}`
              : 'Tobo'
        }
        totalUnits={
          toboModal?.mode === 'add'
            ? (toboModal.product.toboUnits ?? 10)
            : (toboModal?.item.toboTotal ?? 10)
        }
        deliveredUnits={
          toboModal?.mode === 'deliver' ? (toboModal.item.toboDelivered ?? 0) : 0
        }
        allowedBeerIds={
          toboModal?.mode === 'add'
            ? (toboModal.product.toboBeerIds ?? [...TOBO_12_BEER_IDS])
            : (toboModal?.item.toboBeerIds ?? [...TOBO_12_BEER_IDS])
        }
        products={products}
        stockItems={stockItems}
        allowLeavePending={toboModal?.mode === 'add'}
        onClose={() => setToboModal(null)}
        onLeavePending={() => {
          if (toboModal?.mode === 'add' && onAddToboToTab) {
            onAddToboToTab(toboModal.product, []);
          }
        }}
        onConfirmRound={(beers) => {
          if (toboModal?.mode === 'add' && onAddToboToTab) {
            onAddToboToTab(toboModal.product, beers);
          } else if (toboModal?.mode === 'deliver' && onDeliverToboRoundOnTab) {
            onDeliverToboRoundOnTab(toboModal.tabId, toboModal.lineKey, beers);
          }
        }}
      />
    </>
  );
}
