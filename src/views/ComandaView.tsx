import { useEffect, useMemo, useRef, useState } from 'react';
import { BottomSheet } from '../components/BottomSheet';
import { IconGrid, IconPlus } from '../components/Icons';
import { ItemModifierSheet, type ModifiedOrderSelection } from '../components/ItemModifierSheet';
import type { PendingReceiptUpload } from '../components/PaymentCollector';
import { SearchInput } from '../components/SearchInput';
import type {
  OpenTab,
  PaymentAllocation,
  PaymentChannelConfig,
  PaymentChannelId,
  Product,
  TabServiceType,
} from '../types.ts';
import { formatBs, formatUsd, normalizeText, round2, usdToBs } from '../utils/format.ts';
import { ComandaCatalogColumn } from './comanda/ComandaCatalogColumn';
import { ComandaCheckoutSheet } from './comanda/ComandaCheckoutSheet';
import type { ModifyingTarget } from './comanda/comandaHelpers';
import { ComandaTicketColumn } from './comanda/ComandaTicketColumn';
import { SplitTabForm } from './comanda/SplitTabForm';

interface ComandaViewProps {
  businessName: string;
  products: Product[];
  openTabs: OpenTab[];
  activeTabId: string | null;
  bcvRate: number;
  paymentChannels: PaymentChannelConfig[];
  canCharge?: boolean;
  canToggleProducts?: boolean;
  offProductsCount?: number;
  onOpenAvailability?: () => void;
  defaultDeliveryFeeUsd?: number;
  onGoToMesas: () => void;
  onOpenDetailedSale: () => void;
  onNotify: (message: string, tone?: 'success' | 'warn' | 'danger' | 'neutral') => void;
  onSelectTab: (tabId: string) => void;
  onCreateTab: (name: string) => void;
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
  onSetConfirmedItemQty: (tabId: string, productId: string, nextQty: number) => void;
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
  'Para llevar',
];

export function ComandaView({
  businessName,
  products,
  openTabs,
  activeTabId,
  bcvRate,
  paymentChannels,
  canCharge = true,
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
  onSplitTabItems,
  onCloseTabPaid,
  onCloseTabAsDebt,
  onPartialPayTab,
}: ComandaViewProps) {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [rawQuery, setRawQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [quickCategory, setQuickCategory] = useState<string>('__top__');
  const [modifyingTarget, setModifyingTarget] = useState<ModifyingTarget | null>(null);

  // Modals / Bottom sheets
  const [newTabOpen, setNewTabOpen] = useState(false);
  const [newTabName, setNewTabName] = useState('');
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [splitSheetState, setSplitSheetState] = useState<{
    open: boolean;
    preselectLineKey?: string;
  }>({ open: false });

  // Lightweight debounce (65ms) for smooth thumb typing
  useEffect(() => {
    const trimmed = rawQuery.trim();
    const timer = window.setTimeout(
      () => {
        setDebouncedQuery(trimmed);
      },
      trimmed ? 65 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [rawQuery]);

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      map.set(p.id, p);
    }
    return map;
  }, [products]);

  const activeTab = useMemo(
    () => openTabs.find((t) => t.id === activeTabId) ?? openTabs[0] ?? null,
    [openTabs, activeTabId],
  );

  // Auto-scroll active tab pill into view so 3rd+ tables never hide offscreen
  useEffect(() => {
    if (!activeTab) return;
    const el = document.getElementById(`tab-pill-${activeTab.id}`);
    el?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [activeTab]);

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

  // Accent-insensitive, case-insensitive partial match (max 5 suggestions)
  const suggestions = useMemo(() => {
    const q = normalizeText(debouncedQuery);
    if (!q) return [];
    return products
      .filter((p) => normalizeText(p.nombre).includes(q))
      .sort((a, b) => {
        const aStarts = normalizeText(a.nombre).startsWith(q) ? 1 : 0;
        const bStarts = normalizeText(b.nombre).startsWith(q) ? 1 : 0;
        if (aStarts !== bStarts) return bStarts - aStarts;
        return b.usageCount - a.usageCount || a.nombre.localeCompare(b.nombre, 'es');
      })
      .slice(0, 5);
  }, [products, debouncedQuery]);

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
      const unitUsd = product ? round2(product.precioUsd + extrasSum) : item.precioUsd;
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
      const unitUsd = product ? round2(product.precioUsd + extrasSum) : item.precioUsd;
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
    if (product.available === false) {
      onNotify(`${product.nombre} no está disponible.`, 'warn');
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

  const showDropdown = debouncedQuery.length > 0 && searchFocused;

  const handleSelectSuggestion = (product: Product) => {
    handlePickProduct(product);
    setRawQuery('');
    setDebouncedQuery('');
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  };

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
    setNewTabOpen(true);
  };

  const handleCreateTabSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTabName.trim();
    if (!cleaned) return;
    onCreateTab(cleaned);
    setNewTabOpen(false);
    setNewTabName('');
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
      <div className="comanda-sticky">
        <div className="tabs-strip-row">
          <button
            type="button"
            id="btn-back-mesas"
            className="icon-btn mobile-only"
            style={{ width: 40, height: 40 }}
            onClick={onGoToMesas}
            aria-label="Ver todas las mesas"
            title="Todas las mesas"
          >
            <IconGrid size={18} />
          </button>

          <div className="tabs-scroll" role="tablist" aria-label="Cuentas abiertas">
            {openTabs.map((tab) => {
              const confirmedCount = tab.items.reduce((sum, i) => sum + i.cantidad, 0);
              const pendingCount = (tab.draftItems ?? []).reduce((sum, i) => sum + i.cantidad, 0);
              const isActive = activeTab?.id === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`tab-pill-${tab.id}`}
                  aria-selected={isActive}
                  className={`tab-pill ${isActive ? 'active' : ''}`}
                  onClick={() => onSelectTab(tab.id)}
                >
                  <span>{tab.nombre}</span>
                  <span className="tab-pill-count tabular">{confirmedCount}</span>
                  {pendingCount > 0 && (
                    <span className="tab-pill-draft tabular">+{pendingCount}</span>
                  )}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            id="btn-comanda-detallado"
            className="tab-add-btn"
            style={{ borderStyle: 'solid' }}
            onClick={onOpenDetailedSale}
            aria-label="Cobro detallado"
          >
            <span>Detallado</span>
          </button>
          <button
            type="button"
            id="btn-new-tab"
            className="tab-add-btn"
            onClick={handleOpenNewTab}
            aria-label="Nueva cuenta"
          >
            <IconPlus size={16} />
            <span>Nueva</span>
          </button>
        </div>

        {/* Fast Lazy Autocomplete Search Bar */}
        <div
          className="autocomplete-wrap"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && suggestions.length > 0 && showDropdown) {
              e.preventDefault();
              handleSelectSuggestion(suggestions[0]);
            }
            if (e.key === 'Escape') {
              setRawQuery('');
              setDebouncedQuery('');
            }
          }}
        >
          <SearchInput
            id="comanda-search"
            inputRef={searchInputRef}
            value={rawQuery}
            onChange={(val) => {
              setRawQuery(val);
              setSearchFocused(true);
            }}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => {
              window.setTimeout(() => setSearchFocused(false), 120);
            }}
            placeholder="Buscar producto (+1 directo)..."
            ariaLabel="Buscar producto para agregar"
          />

          {showDropdown && (
            <div
              className="autocomplete-dropdown"
              id="comanda-autocomplete-list"
              role="listbox"
              aria-label="Sugerencias de productos"
            >
              {suggestions.length === 0 ? (
                <div className="autocomplete-empty">
                  Sin coincidencias para &ldquo;{debouncedQuery}&rdquo;
                </div>
              ) : (
                suggestions.map((product) => {
                  const isUnavailable = product.available === false;
                  const isOut = product.stock === 0 || isUnavailable;
                  const isLow =
                    !isUnavailable && product.stock > 0 && product.stock <= product.stockMinimo;
                  const priceBs = usdToBs(product.precioUsd, bcvRate);
                  return (
                    <button
                      key={product.id}
                      type="button"
                      role="option"
                      id={`suggest-${product.id}`}
                      className="autocomplete-item"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSelectSuggestion(product)}
                    >
                      <div className="autocomplete-item-main">
                        <div className="autocomplete-item-name">{product.nombre}</div>
                        <div className="autocomplete-item-meta">
                          <span>{product.categoria}</span>
                          <span
                            className={`status-pill tabular ${isOut ? 'out' : isLow ? 'low' : 'ok'}`}
                          >
                            {isUnavailable
                              ? 'OFF'
                              : isOut
                                ? 'Agotado'
                                : isLow
                                  ? `Stock bajo: ${product.stock}`
                                  : `Stock: ${product.stock}`}
                          </span>
                        </div>
                      </div>
                      <div className="autocomplete-item-prices tabular">
                        <div className="autocomplete-price-usd">
                          {formatUsd(product.precioUsd)}
                        </div>
                        <div className="autocomplete-price-bs">{formatBs(priceBs)}</div>
                      </div>
                      <span className="autocomplete-plus" aria-hidden="true">
                        +1
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main Responsive POS Workspace (1 col mobile | 2 col desktop: Catalog Left, Ticket Right) */}
      <div className="view-section">
        <div className="comanda-workspace">
          {/* Active Ticket Column (Top on Mobile, Sticky Right on Desktop) */}
          <ComandaTicketColumn
            businessName={businessName}
            activeTab={activeTab}
            productMap={productMap}
            draftLines={draftLines}
            draftUnits={draftUnits}
            confirmedLines={confirmedLines}
            stockWarningsCount={stockWarningsCount}
            tabTotalUsd={tabTotalUsd}
            tabTotalBs={tabTotalBs}
            bcvRate={bcvRate}
            canCharge={canCharge}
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
          />

          {/* Catalog Column (Below on Mobile, Full Left POS Grid on Desktop) */}
          {products.length > 0 && (
            <ComandaCatalogColumn
              products={products}
              activeTab={activeTab}
              bcvRate={bcvRate}
              quickCategory={quickCategory}
              onChangeQuickCategory={setQuickCategory}
              canToggleProducts={canToggleProducts}
              offProductsCount={offProductsCount}
              onOpenAvailability={onOpenAvailability}
              canAddModified={Boolean(onAddModifiedProductDirect || onAddModifiedProductToDraft)}
              onPickProduct={handlePickProduct}
              onQuickDecrementProduct={onQuickDecrementProduct}
              onOpenModifiers={(product) => setModifyingTarget({ mode: 'add', product })}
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
                onClick={() => setNewTabName(preset)}
              >
                {preset}
              </button>
            ))}
          </div>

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
        onPartialPayTab={onPartialPayTab}
      />

      <ItemModifierSheet
        product={modifyingTarget?.product ?? null}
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
      />
    </>
  );
}
