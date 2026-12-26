import { useEffect, useMemo, useRef, useState } from 'react';
import { BottomSheet } from '../components/BottomSheet';
import {
  IconAlert,
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconEdit,
  IconGrid,
  IconPlus,
  IconSplit,
  IconTrash,
} from '../components/Icons';
import {
  ItemModifierSheet,
  type InitialModifierSelection,
  type ModifiedOrderSelection,
} from '../components/ItemModifierSheet';
import { PaymentCollector, type PendingReceiptUpload } from '../components/PaymentCollector';
import { SearchInput } from '../components/SearchInput';
import { formatWhatsAppTabText } from '../data/accounting.ts';
import { sortCategoriesByMenuOrder } from '../data/menuCatalog.ts';
import type {
  OpenTab,
  PaymentAllocation,
  PaymentChannelConfig,
  PaymentChannelId,
  Product,
  TabServiceType,
} from '../types.ts';
import { copyPlainText } from '../utils/clipboard.ts';
import {
  formatBs,
  formatRate,
  formatUsd,
  normalizeText,
  parseDecimalInput,
  round2,
  usdToBs,
} from '../utils/format.ts';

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

type ModifyingTarget =
  | { mode: 'add'; product: Product }
  | {
      mode: 'edit';
      tabId: string;
      lineKey: string;
      product: Product;
      initialSelection: InitialModifierSelection;
    };

function productHasModifiers(product: Product | undefined): boolean {
  if (!product) return false;
  return Boolean(
    (product.removableIngredients && product.removableIngredients.length > 0) ||
      (product.mixerChoices && product.mixerChoices.length > 0) ||
      (product.extras && product.extras.length > 0),
  );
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
  const [draftTrayExpanded, setDraftTrayExpanded] = useState(true);
  const [modifyingTarget, setModifyingTarget] = useState<ModifyingTarget | null>(null);

  // Modals / Bottom sheets
  const [newTabOpen, setNewTabOpen] = useState(false);
  const [newTabName, setNewTabName] = useState('');
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutMode, setCheckoutMode] = useState<'full' | 'partial'>('full');
  const [partialMap, setPartialMap] = useState<Record<string, number>>({});
  const [partialPayer, setPartialPayer] = useState('');

  const resetCheckoutState = () => {
    setCheckoutMode('full');
    setPartialMap({});
    setPartialPayer('');
  };
  const [splitSheetState, setSplitSheetState] = useState<{
    open: boolean;
    preselectLineKey?: string;
  }>({ open: false });
  const [deliveryFeeDraft, setDeliveryFeeDraft] = useState<string | null>(null);
  const deliveryTimerRef = useRef<number | null>(null);
  const deliveryPendingRef = useRef<{ tabId: string; fee: number } | null>(null);
  const onUpdateTabServiceRef = useRef(onUpdateTabService);
  useEffect(() => {
    onUpdateTabServiceRef.current = onUpdateTabService;
  }, [onUpdateTabService]);

  const flushDeliveryFee = () => {
    if (deliveryTimerRef.current !== null) {
      window.clearTimeout(deliveryTimerRef.current);
      deliveryTimerRef.current = null;
    }
    const pending = deliveryPendingRef.current;
    if (pending) {
      deliveryPendingRef.current = null;
      onUpdateTabServiceRef.current?.(pending.tabId, 'delivery', pending.fee);
    }
  };

  useEffect(() => {
    return () => {
      if (deliveryTimerRef.current !== null) {
        window.clearTimeout(deliveryTimerRef.current);
      }
      const pending = deliveryPendingRef.current;
      if (pending) {
        deliveryPendingRef.current = null;
        onUpdateTabServiceRef.current?.(pending.tabId, 'delivery', pending.fee);
      }
    };
  }, []);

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

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.categoria) set.add(p.categoria);
    }
    return sortCategoriesByMenuOrder(set);
  }, [products]);

  const quickProducts = useMemo(() => {
    const sorted = [...products]
      .filter((p) => quickCategory === '__top__' || p.categoria === quickCategory)
      .sort((a, b) => {
        const aOff = a.available === false ? 1 : 0;
        const bOff = b.available === false ? 1 : 0;
        if (aOff !== bOff) return aOff - bOff;
        return b.usageCount - a.usageCount || a.nombre.localeCompare(b.nombre, 'es');
      });
    return quickCategory === '__top__' ? sorted.slice(0, 16) : sorted;
  }, [products, quickCategory]);

  const activeTabQtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    if (!activeTab) return map;
    for (const item of activeTab.items) {
      map.set(item.productId, (map.get(item.productId) ?? 0) + item.cantidad);
    }
    return map;
  }, [activeTab]);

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
  const draftTotalUsd = useMemo(
    () => round2(draftLines.reduce((sum, l) => sum + l.subtotalUsd, 0)),
    [draftLines],
  );
  const draftTotalBs = useMemo(() => usdToBs(draftTotalUsd, bcvRate), [draftTotalUsd, bcvRate]);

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

  const lastRoundSummary = useMemo(() => {
    const items = activeTab?.lastRoundItems ?? [];
    if (items.length === 0) return null;
    const units = items.reduce((sum, i) => sum + i.cantidad, 0);
    const preview = items.map((i) => `${i.cantidad}× ${i.nombre}`).join(', ');
    return { units, preview };
  }, [activeTab]);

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
          <div className="comanda-ticket-col">
            {!activeTab ? (
              <div className="empty-state">
                <h2 className="empty-state-title">Sin cuentas abiertas</h2>
                <p className="empty-state-text">Crea una o busca un producto.</p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleOpenNewTab}
                  style={{ marginTop: 6 }}
                >
                  <IconPlus size={18} />
                  <span>Nueva cuenta</span>
                </button>
              </div>
            ) : (
              <>
                <div className="active-tab-bar">
                  <div className="active-tab-title-wrap">
                    <h2 className="active-tab-title">{activeTab.nombre}</h2>
                    <span className="status-pill neutral tabular">
                      {confirmedLines.reduce((sum, l) => sum + l.cantidad, 0)} uds
                    </span>
                  </div>
                  <div className="active-tab-actions">
                    {confirmedLines.length > 0 && (
                      <>
                        <button
                          type="button"
                          id="btn-copy-tab"
                          className="icon-btn"
                          style={{ width: 38, height: 38 }}
                          onClick={async () => {
                            const text = formatWhatsAppTabText({
                              businessName,
                              tabName: activeTab.nombre,
                              items: confirmedLines.map((l) => ({
                                nombre: l.nombre,
                                cantidad: l.cantidad,
                                subtotalUsd: l.subtotalUsd,
                              })),
                              totalUsd: tabTotalUsd,
                              totalBs: tabTotalBs,
                              bcvRate,
                            });
                            const ok = await copyPlainText(text);
                            onNotify(
                              ok ? 'Cuenta copiada para WhatsApp.' : 'No se pudo copiar.',
                              ok ? 'success' : 'warn',
                            );
                          }}
                          aria-label="Copiar cuenta para WhatsApp"
                          title="Copiar cuenta"
                        >
                          <IconCopy size={16} />
                        </button>
                        <button
                          type="button"
                          id="btn-split-tab"
                          className="btn btn-xs btn-secondary"
                          style={{ minHeight: 38, padding: '0 10px' }}
                          onClick={() => setSplitSheetState({ open: true })}
                          aria-label="Separar cuenta"
                          title="Separar cuenta"
                        >
                          <IconSplit size={16} />
                          <span>Separar</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      id="btn-rename-tab"
                      className="icon-btn"
                      style={{ width: 38, height: 38 }}
                      onClick={handleOpenRename}
                      aria-label="Renombrar cuenta"
                      title="Renombrar cuenta"
                    >
                      <IconEdit size={16} />
                    </button>
                    <button
                      type="button"
                      id="btn-delete-tab"
                      className="icon-btn"
                      style={{ width: 38, height: 38, color: 'var(--danger-text)' }}
                      onClick={() => setConfirmDeleteOpen(true)}
                      aria-label="Cancelar cuenta"
                      title="Cancelar cuenta"
                    >
                      <IconTrash size={16} />
                    </button>
                  </div>
                </div>

                {onUpdateTabService && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      flexWrap: 'wrap',
                      marginBottom: 8,
                    }}
                  >
                    {(
                      [
                        ['local', 'En local'],
                        ['llevar', 'Para llevar'],
                        ['delivery', 'Delivery'],
                      ] as const
                    ).map(([svc, label]) => {
                      const active = (activeTab.serviceType ?? 'local') === svc;
                      return (
                        <button
                          key={svc}
                          type="button"
                          className={`filter-chip ${active ? 'active' : ''}`}
                          onClick={() =>
                            onUpdateTabService(
                              activeTab.id,
                              svc,
                              svc === 'delivery'
                                ? (activeTab.deliveryFeeUsd ?? defaultDeliveryFeeUsd)
                                : 0,
                            )
                          }
                        >
                          {label}
                        </button>
                      );
                    })}
                    {activeTab.serviceType === 'delivery' && (
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <span>Envío $:</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="field-input tabular"
                          style={{ width: 68, minHeight: 32, padding: '0 8px', fontSize: '0.82rem' }}
                          value={
                            deliveryFeeDraft ??
                            String(activeTab.deliveryFeeUsd ?? defaultDeliveryFeeUsd)
                          }
                          onChange={(e) => {
                            const raw = e.target.value;
                            setDeliveryFeeDraft(raw);
                            const val = parseDecimalInput(raw);
                            const safeFee = Number.isFinite(val) && val >= 0 ? round2(val) : 0;
                            deliveryPendingRef.current = { tabId: activeTab.id, fee: safeFee };
                            if (deliveryTimerRef.current !== null) {
                              window.clearTimeout(deliveryTimerRef.current);
                            }
                            deliveryTimerRef.current = window.setTimeout(() => {
                              flushDeliveryFee();
                            }, 450);
                          }}
                          onBlur={() => {
                            flushDeliveryFee();
                            setDeliveryFeeDraft(null);
                          }}
                          aria-label="Costo de delivery en dólares"
                        />
                      </label>
                    )}
                  </div>
                )}

                {stockWarningsCount > 0 && (
                  <div className="banner danger">
                    <IconAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>
                      {stockWarningsCount === 1
                        ? '1 producto supera el stock disponible.'
                        : `${stockWarningsCount} productos superan el stock disponible.`}
                    </span>
                  </div>
                )}

                {/* 1-Tap Repeat Last Round Shortcut (when no draft active) */}
                {draftLines.length === 0 && lastRoundSummary && (
                  <button
                    type="button"
                    id="btn-repeat-round"
                    className="repeat-round-btn"
                    onClick={() => onRepeatLastRound(activeTab.id)}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div>↻ Repetir última ronda (+{lastRoundSummary.units})</div>
                      <div
                        style={{
                          fontSize: '0.75rem',
                          color: 'var(--text-secondary)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {lastRoundSummary.preview}
                      </div>
                    </div>
                    <span className="status-pill ok">+1 toque</span>
                  </button>
                )}

                {/* NUEVA RONDA TRAY (Pinned in thumb zone on mobile = ZERO layout shift; docked inline in ticket column on desktop) */}
                {draftLines.length > 0 && (
                  <section
                    className="draft-tray"
                    id="draft-round-card"
                    aria-label="Nueva ronda por confirmar"
                  >
                    <div className="draft-round-head">
                      <button
                        type="button"
                        id="btn-toggle-draft-tray"
                        className="draft-round-title tabular"
                        onClick={() => setDraftTrayExpanded((v) => !v)}
                        aria-expanded={draftTrayExpanded}
                      >
                        <span>Nueva ronda</span>
                        <span className="status-pill debt">+{draftUnits}</span>
                        <IconChevronDown
                          size={15}
                          style={{
                            transform: draftTrayExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                            transition: 'transform 0.15s ease',
                          }}
                        />
                      </button>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="tabular" style={{ fontSize: '0.84rem', fontWeight: 800 }}>
                          {formatUsd(draftTotalUsd)}{' '}
                          <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                            ({formatBs(draftTotalBs)})
                          </span>
                        </span>
                        <button
                          type="button"
                          id="btn-discard-round"
                          className="btn btn-xs btn-ghost"
                          onClick={() => onDiscardDraft(activeTab.id)}
                        >
                          Descartar
                        </button>
                      </div>
                    </div>

                    {draftTrayExpanded && (
                      <div className="draft-tray-items">
                        {draftLines.map((line) => {
                          const modParts = [
                            line.mixerLabel ? `Con ${line.mixerLabel}` : '',
                            line.removed?.length ? `Sin ${line.removed.join(', ')}` : '',
                            line.extras?.length
                              ? `+ ${line.extras.map((e) => e.label).join(', ')}`
                              : '',
                            line.note ? line.note : '',
                          ].filter(Boolean);
                          return (
                            <div
                              key={line.lineKey}
                              id={`draft-line-${line.lineKey}`}
                              className={`draft-line-row ${line.exceedsStock ? 'stock-warn' : ''}`}
                            >
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                                  {line.nombre}
                                </div>
                                {modParts.length > 0 && (
                                  <div
                                    style={{
                                      fontSize: '0.72rem',
                                      color: 'var(--teal-accent)',
                                      fontWeight: 600,
                                    }}
                                  >
                                    {modParts.join(' · ')}
                                  </div>
                                )}
                                <div
                                  className="tabular"
                                  style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}
                                >
                                  {formatUsd(line.subtotalUsd)} · {formatBs(line.subtotalBs)}
                                  {line.alreadyConfirmed > 0
                                    ? ` · ya tiene ${line.alreadyConfirmed}`
                                    : ''}
                                </div>
                              </div>
                              <div className="qty-stepper">
                                <button
                                  type="button"
                                  id={`draft-minus-${line.lineKey}`}
                                  className={`qty-btn ${line.cantidad === 1 ? 'minus-remove' : ''}`}
                                  style={{ width: 36, height: 34 }}
                                  onClick={() =>
                                    onUpdateDraftQty(activeTab.id, line.lineId ?? line.productId, -1)
                                  }
                                  aria-label={`Restar 1 ${line.nombre} de la ronda`}
                                >
                                  −
                                </button>
                                <span className="qty-value tabular">{line.cantidad}</span>
                                <button
                                  type="button"
                                  id={`draft-plus-${line.lineKey}`}
                                  className="qty-btn plus"
                                  style={{ width: 36, height: 34 }}
                                  onClick={() =>
                                    onUpdateDraftQty(activeTab.id, line.lineId ?? line.productId, 1)
                                  }
                                  aria-label={`Sumar 1 ${line.nombre} a la ronda`}
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <button
                      type="button"
                      id="btn-commit-round"
                      className="btn btn-primary btn-block"
                      onClick={() => onCommitDraftRound(activeTab.id)}
                    >
                      <IconCheck size={18} />
                      <span>Confirmar ronda (+{draftUnits})</span>
                    </button>
                  </section>
                )}

                {/* EN CUENTA (Confirmed items — protected by confirmation prompt) */}
                {confirmedLines.length === 0 ? (
                  <div className="empty-state">
                    <h3 className="empty-state-title">Cuenta vacía</h3>
                    <p className="empty-state-text">
                      {draftLines.length > 0
                        ? 'Confirma la nueva ronda para sumarla.'
                        : 'Busca arriba o toca un producto.'}
                    </p>
                  </div>
                ) : (
                  <section aria-label="Productos en cuenta" className="form-stack" style={{ gap: 8 }}>
                    <div className="section-header">
                      <span className="mono-kicker">En cuenta</span>
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        Toca − / + para corregir
                      </span>
                    </div>
                    <div className="order-lines" id="active-order-lines">
                      {confirmedLines.map((line) => {
                        const hasStockIssue = line.exceedsOwnStock || line.exceedsCombinedStock;
                        const unitBs = usdToBs(line.unitUsd, bcvRate);
                        const modParts = [
                          line.mixerLabel ? `Con ${line.mixerLabel}` : '',
                          line.removed?.length ? `Sin ${line.removed.join(', ')}` : '',
                          line.extras?.length
                            ? `+ ${line.extras.map((e) => e.label).join(', ')}`
                            : '',
                          line.note ? line.note : '',
                        ].filter(Boolean);
                        const targetKey = line.lineId ?? line.productId;
                        return (
                          <div
                            key={line.lineKey}
                            className={`order-line ${hasStockIssue ? 'stock-warn' : ''}`}
                            id={`order-line-${line.lineKey}`}
                          >
                            <div className="order-line-top">
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'flex-start',
                                  gap: 9,
                                  minWidth: 0,
                                  flex: 1,
                                }}
                              >
                                <span className="confirmed-qty-chip">{line.cantidad}×</span>
                                <div className="order-line-info">
                                  <div className="order-line-name">
                                    {line.nombre}
                                    {line.prepStatus === 'ready' && (
                                      <span
                                        className="status-pill ok"
                                        style={{ marginLeft: 6, fontSize: '0.68rem' }}
                                      >
                                        Listo
                                      </span>
                                    )}
                                  </div>
                                  {modParts.length > 0 && (
                                    <div
                                      style={{
                                        fontSize: '0.74rem',
                                        color: 'var(--teal-accent)',
                                        fontWeight: 600,
                                        marginTop: 2,
                                      }}
                                    >
                                      {modParts.join(' · ')}
                                    </div>
                                  )}
                                  <div className="order-line-unit tabular">
                                    {formatUsd(line.unitUsd)} · {formatBs(unitBs)} c/u
                                  </div>
                                </div>
                              </div>
                              <div className="order-line-subtotal tabular">
                                <div className="order-line-usd">{formatUsd(line.subtotalUsd)}</div>
                                <div className="order-line-bs">{formatBs(line.subtotalBs)}</div>
                              </div>
                            </div>

                            <div className="order-line-bottom">
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <div className="qty-stepper">
                                  <button
                                    type="button"
                                    id={`qty-minus-${line.lineKey}`}
                                    className={`qty-btn ${line.cantidad === 1 ? 'minus-remove' : ''}`}
                                    onClick={() =>
                                      onSetConfirmedItemQty(
                                        activeTab.id,
                                        targetKey,
                                        Math.max(0, line.cantidad - 1),
                                      )
                                    }
                                    aria-label={`Restar 1 ${line.nombre} de la cuenta`}
                                  >
                                    −
                                  </button>
                                  <span className="qty-value tabular">{line.cantidad}</span>
                                  <button
                                    type="button"
                                    id={`qty-plus-${line.lineKey}`}
                                    className="qty-btn plus"
                                    onClick={() =>
                                      onSetConfirmedItemQty(
                                        activeTab.id,
                                        targetKey,
                                        line.cantidad + 1,
                                      )
                                    }
                                    aria-label={`Sumar 1 ${line.nombre} en la cuenta`}
                                  >
                                    +
                                  </button>
                                </div>
                                {(() => {
                                  const prod = productMap.get(line.productId);
                                  const showOptionsLabel =
                                    productHasModifiers(prod) || modParts.length > 0;
                                  if (!prod || !onUpdateLineModifiers) return null;
                                  return (
                                    <button
                                      type="button"
                                      id={`line-options-${line.lineKey}`}
                                      className="btn btn-xs btn-secondary"
                                      onClick={() =>
                                        setModifyingTarget({
                                          mode: 'edit',
                                          tabId: activeTab.id,
                                          lineKey: targetKey,
                                          product: prod,
                                          initialSelection: {
                                            quantity: line.cantidad,
                                            removed: line.removed,
                                            extras: line.extras,
                                            mixerLabel: line.mixerLabel,
                                            note: line.note,
                                          },
                                        })
                                      }
                                    >
                                      {showOptionsLabel ? 'Opciones' : 'Nota'}
                                    </button>
                                  );
                                })()}
                                <button
                                  type="button"
                                  id={`qty-split-${line.lineKey}`}
                                  className="btn btn-xs btn-ghost"
                                  onClick={() =>
                                    setSplitSheetState({
                                      open: true,
                                      preselectLineKey: line.lineKey,
                                    })
                                  }
                                >
                                  Separar
                                </button>
                              </div>

                              {hasStockIssue ? (
                                <span className="stock-alert-inline tabular">
                                  <IconAlert size={14} />
                                  {line.availableStock === 0
                                    ? 'Sin stock'
                                    : line.exceedsOwnStock
                                      ? `Supera stock (${line.availableStock} disp.)`
                                      : `${line.totalReserved} en mesas / ${line.availableStock} disp.`}
                                </span>
                              ) : (
                                <span className="status-pill neutral tabular">
                                  Stock: {line.availableStock}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Checkout Bar (Sticky bottom on mobile when no draft active; always docked inside right ticket on desktop) */}
                {confirmedLines.length > 0 && (
                  <div
                    className={`checkout-bar ${draftLines.length > 0 ? 'desktop-only' : ''}`}
                    id="comanda-checkout-bar"
                  >
                    <div className="checkout-totals tabular">
                      <div className="checkout-label">Total · {activeTab.nombre}</div>
                      <div className="checkout-usd">{formatUsd(tabTotalUsd)}</div>
                      <div className="checkout-bs">{formatBs(tabTotalBs)}</div>
                    </div>
                    {canCharge && (
                      <button
                        type="button"
                        id="btn-open-checkout"
                        className="checkout-cta"
                        onClick={() => {
                          resetCheckoutState();
                          setCheckoutOpen(true);
                        }}
                      >
                        <IconCheck size={20} />
                        <span>Cobrar</span>
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Catalog Column (Below on Mobile, Full Left POS Grid on Desktop) */}
          {products.length > 0 && (
            <div className="comanda-catalog-col">
              <section className="quick-strip" aria-label="Menú rápido">
                <div className="section-header" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <span className="mono-kicker">Menú</span>
                  {canToggleProducts && onOpenAvailability && (
                    <button
                      type="button"
                      id="btn-comanda-availability"
                      className="btn btn-xs btn-secondary"
                      onClick={onOpenAvailability}
                    >
                      <span>Disponibilidad</span>
                      {offProductsCount > 0 && (
                        <span className="status-pill out tabular" style={{ marginLeft: 4 }}>
                          {offProductsCount} OFF
                        </span>
                      )}
                    </button>
                  )}
                </div>

                <div className="chips-scroll-wrap" id="comanda-categories-carousel">
                  <div className="chips-scroll" role="group" aria-label="Categorías">
                    <button
                      type="button"
                      className={`filter-chip ${quickCategory === '__top__' ? 'active' : ''}`}
                      onClick={() => setQuickCategory('__top__')}
                    >
                      Más usados
                    </button>
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        className={`filter-chip ${quickCategory === cat ? 'active' : ''}`}
                        onClick={() => setQuickCategory(cat)}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                  <span className="chips-scroll-hint" aria-hidden="true">
                    ›
                  </span>
                </div>

                <div className="quick-products-grid">
                  {quickProducts.map((product) => {
                    const isUnavailable = product.available === false;
                    const isOut = product.stock === 0 || isUnavailable;
                    const isLow =
                      !isUnavailable && product.stock > 0 && product.stock <= product.stockMinimo;
                    const priceBs = usdToBs(product.precioUsd, bcvRate);
                    const inTabQty = activeTabQtyByProduct.get(product.id) ?? 0;
                    const hasMods = productHasModifiers(product);
                    const showMinusBtn = inTabQty > 0 && Boolean(activeTab && onQuickDecrementProduct);
                    const showOptBtn =
                      !isUnavailable &&
                      hasMods &&
                      Boolean(onAddModifiedProductDirect || onAddModifiedProductToDraft);

                    return (
                      <div
                        key={product.id}
                        className={`quick-product-card ${isOut ? 'out-of-stock' : ''} ${
                          inTabQty > 0 ? 'in-tab' : ''
                        }`}
                      >
                        <button
                          type="button"
                          id={`quick-add-${product.id}`}
                          className="quick-product-main"
                          onClick={() => handlePickProduct(product)}
                        >
                          <div className="quick-product-head-row">
                            <div className="quick-product-name">{product.nombre}</div>
                            {inTabQty > 0 && (
                              <span className="quick-product-qty-badge tabular">×{inTabQty}</span>
                            )}
                          </div>
                          <div className="quick-product-foot tabular">
                            <div>
                              <div className="quick-product-usd">{formatUsd(product.precioUsd)}</div>
                              <div className="quick-product-bs">{formatBs(priceBs)}</div>
                            </div>
                            {isUnavailable ? (
                              <span className="status-pill out">OFF</span>
                            ) : isOut || isLow ? (
                              <span className={`status-pill tabular ${isOut ? 'out' : 'low'}`}>
                                {isOut ? '0' : `${product.stock}`}
                              </span>
                            ) : null}
                          </div>
                        </button>
                        {(showMinusBtn || showOptBtn) && (
                          <div className="quick-product-card-actions">
                            {showMinusBtn && activeTab && onQuickDecrementProduct && (
                              <button
                                type="button"
                                id={`quick-minus-${product.id}`}
                                className="quick-card-act-btn minus"
                                onClick={() => onQuickDecrementProduct(activeTab.id, product.id)}
                                aria-label={`Restar 1 ${product.nombre}`}
                              >
                                −1
                              </button>
                            )}
                            {showOptBtn && (
                              <button
                                type="button"
                                id={`quick-opt-${product.id}`}
                                className="quick-card-act-btn"
                                onClick={() => setModifyingTarget({ mode: 'add', product })}
                                aria-label={`Opciones para ${product.nombre}`}
                              >
                                + Opc.
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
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
      <BottomSheet
        open={checkoutOpen}
        title={`Cobrar · ${activeTab?.nombre ?? ''}`}
        onClose={() => {
          setCheckoutOpen(false);
          resetCheckoutState();
        }}
        id="checkout-sheet"
      >
        {checkoutOpen && activeTab && (() => {
          const totalConfirmedUnits = confirmedLines.reduce((sum, l) => sum + l.cantidad, 0);
          let partialUnits = 0;
          let partialItemsUsd = 0;
          const partialMoves: Array<{ lineKey: string; quantity: number }> = [];
          for (const line of confirmedLines) {
            const q = Math.min(line.cantidad, Math.max(0, partialMap[line.lineKey] ?? 0));
            if (q > 0) {
              partialUnits += q;
              partialItemsUsd = round2(partialItemsUsd + round2(line.unitUsd * q));
              partialMoves.push({ lineKey: line.lineKey, quantity: q });
            }
          }
          const partialIsAll = partialUnits > 0 && partialUnits === totalConfirmedUnits;
          const partialDeliveryFee =
            partialIsAll && activeTab.serviceType === 'delivery'
              ? round2(Math.max(0, activeTab.deliveryFeeUsd ?? 0))
              : 0;
          const partialTotalUsd = round2(partialItemsUsd + partialDeliveryFee);
          const partialTotalBs = usdToBs(partialTotalUsd, bcvRate);
          const remainingUnits = Math.max(0, totalConfirmedUnits - partialUnits);

          return (
            <div className="form-stack">
              {onPartialPayTab && confirmedLines.length > 0 && (
                <div className="segmented" role="tablist" aria-label="Tipo de cobro">
                  <button
                    type="button"
                    role="tab"
                    id="checkout-mode-full"
                    aria-selected={checkoutMode === 'full'}
                    className={`segmented-btn ${checkoutMode === 'full' ? 'active' : ''}`}
                    onClick={() => setCheckoutMode('full')}
                  >
                    Cuenta completa
                  </button>
                  <button
                    type="button"
                    role="tab"
                    id="checkout-mode-partial"
                    aria-selected={checkoutMode === 'partial'}
                    className={`segmented-btn ${checkoutMode === 'partial' ? 'active' : ''}`}
                    onClick={() => setCheckoutMode('partial')}
                  >
                    Cobro parcial
                  </button>
                </div>
              )}

              {draftLines.length > 0 && (
                <div className="banner warn" style={{ flexDirection: 'column', gap: 8 }}>
                  <span>
                    Hay <strong>{draftUnits} uds</strong> en nueva ronda sin confirmar.
                  </span>
                  <div style={{ display: 'flex', gap: 8, width: '100%' }}>
                    <button
                      type="button"
                      className="btn btn-xs btn-primary"
                      onClick={() => onCommitDraftRound(activeTab.id)}
                    >
                      Sumar a cuenta
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-secondary"
                      onClick={() => onDiscardDraft(activeTab.id)}
                    >
                      Descartar ronda
                    </button>
                  </div>
                </div>
              )}

              {checkoutMode === 'partial' && onPartialPayTab ? (
                <>
                  <div className="field-group">
                    <label className="field-label" htmlFor="partial-payer-input">
                      Quién paga (opcional)
                    </label>
                    <input
                      id="partial-payer-input"
                      type="text"
                      className="field-input"
                      value={partialPayer}
                      onChange={(e) => setPartialPayer(e.target.value)}
                      placeholder="Ej. Carlos, Silla 2"
                      maxLength={24}
                    />
                  </div>

                  <div className="field-group">
                    <span className="field-label">Elige lo que se va a pagar ahora</span>
                    <div className="order-lines" style={{ gap: 7 }}>
                      {confirmedLines.map((line) => {
                        const qty = Math.min(line.cantidad, Math.max(0, partialMap[line.lineKey] ?? 0));
                        const modParts = [
                          line.mixerLabel ? `Con ${line.mixerLabel}` : '',
                          line.removed && line.removed.length > 0 ? `Sin ${line.removed.join(', ')}` : '',
                          line.extras && line.extras.length > 0
                            ? `+ ${line.extras.map((e) => e.label).join(', ')}`
                            : '',
                          line.note ? line.note : '',
                        ].filter(Boolean);
                        return (
                          <div
                            key={line.lineKey}
                            id={`partial-row-${line.lineKey}`}
                            className={`split-item-row ${qty > 0 ? 'selected' : ''}`}
                          >
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontSize: '0.88rem', fontWeight: 700 }}>{line.nombre}</div>
                              {modParts.length > 0 && (
                                <div style={{ fontSize: '0.72rem', color: 'var(--accent-strong)', marginTop: 1 }}>
                                  {modParts.join(' · ')}
                                </div>
                              )}
                              <div className="tabular" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                                En cuenta: {line.cantidad} · {formatUsd(line.unitUsd)} c/u
                              </div>
                            </div>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <div className="qty-stepper">
                                <button
                                  type="button"
                                  id={`partial-minus-${line.lineKey}`}
                                  className="qty-btn"
                                  style={{ width: 34, height: 34 }}
                                  onClick={() =>
                                    setPartialMap((prev) => ({
                                      ...prev,
                                      [line.lineKey]: Math.max(0, qty - 1),
                                    }))
                                  }
                                  aria-label={`Restar ${line.nombre} del cobro parcial`}
                                >
                                  −
                                </button>
                                <span className="qty-value tabular" id={`partial-val-${line.lineKey}`}>
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  id={`partial-plus-${line.lineKey}`}
                                  className="qty-btn plus"
                                  style={{ width: 34, height: 34 }}
                                  onClick={() =>
                                    setPartialMap((prev) => ({
                                      ...prev,
                                      [line.lineKey]: Math.min(line.cantidad, qty + 1),
                                    }))
                                  }
                                  aria-label={`Sumar ${line.nombre} al cobro parcial`}
                                >
                                  +
                                </button>
                              </div>
                              <button
                                type="button"
                                id={`partial-all-${line.lineKey}`}
                                className="btn btn-xs btn-ghost"
                                onClick={() =>
                                  setPartialMap((prev) => ({
                                    ...prev,
                                    [line.lineKey]: qty === line.cantidad ? 0 : line.cantidad,
                                  }))
                                }
                              >
                                {qty === line.cantidad ? '0' : 'Todo'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="card-elevated tabular" style={{ textAlign: 'center', padding: '12px' }} id="partial-summary-box">
                    <div className="checkout-label">Total a cobrar ahora</div>
                    <div style={{ fontSize: '1.75rem', fontWeight: 900, lineHeight: 1.15, marginTop: 2 }}>
                      {formatUsd(partialTotalUsd)}
                    </div>
                    <div style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--lagoon-strong)', marginTop: 2 }}>
                      {formatBs(partialTotalBs)}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 5 }}>
                      {partialUnits === 0
                        ? 'Selecciona al menos 1 producto para cobrar.'
                        : partialIsAll
                          ? 'Se seleccionó toda la cuenta: cerrará la mesa completa.'
                          : `${partialUnits} uds ahora · quedan ${remainingUnits} uds abiertas en ${activeTab.nombre}`}
                    </div>
                  </div>

                  {partialUnits > 0 && (
                    <PaymentCollector
                      key={`partial-${activeTab.id}-${partialTotalUsd}-${bcvRate}`}
                      channels={paymentChannels}
                      totalUsd={partialTotalUsd}
                      totalBs={partialTotalBs}
                      bcvRate={bcvRate}
                      allowDebt={false}
                      busy={checkoutBusy}
                      confirmPaidLabel={
                        partialIsAll ? 'Cobrar y cerrar cuenta' : 'Confirmar cobro parcial'
                      }
                      onConfirmPaid={async (payments, tipUsd, tipBs, tipChannelId, receiptUploads) => {
                        if (checkoutBusy) return;
                        setCheckoutBusy(true);
                        try {
                          const ok = await onPartialPayTab(
                            activeTab.id,
                            partialMoves,
                            partialPayer.trim(),
                            payments,
                            tipUsd,
                            tipBs,
                            tipChannelId,
                            receiptUploads,
                          );
                          if (ok !== false) {
                            setCheckoutOpen(false);
                            resetCheckoutState();
                          }
                        } finally {
                          setCheckoutBusy(false);
                        }
                      }}
                    />
                  )}
                </>
              ) : (
                <>
                  <div className="card-elevated tabular" style={{ textAlign: 'center', padding: '12px' }}>
                    <div className="checkout-label">Total</div>
                    <div style={{ fontSize: '1.9rem', fontWeight: 900, lineHeight: 1.15, marginTop: 2 }}>
                      {formatUsd(tabTotalUsd)}
                    </div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--lagoon-strong)', marginTop: 2 }}>
                      {formatBs(tabTotalBs)}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 5 }}>
                      Tasa BCV: <strong>Bs {formatRate(bcvRate)}</strong> ·{' '}
                      {totalConfirmedUnits} uds
                    </div>
                  </div>

                  {stockWarningsCount > 0 && (
                    <div className="banner warn">
                      <IconAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>Algunos productos superan el stock disponible.</span>
                    </div>
                  )}

                  <PaymentCollector
                    key={`${activeTab.id}-${tabTotalUsd}-${bcvRate}`}
                    channels={paymentChannels}
                    totalUsd={tabTotalUsd}
                    totalBs={tabTotalBs}
                    bcvRate={bcvRate}
                    allowDebt
                    busy={checkoutBusy}
                    confirmPaidLabel="Confirmar cobro"
                    onConfirmPaid={async (payments, tipUsd, tipBs, tipChannelId, receiptUploads) => {
                      if (checkoutBusy) return;
                      setCheckoutBusy(true);
                      try {
                        const ok = await onCloseTabPaid(
                          activeTab.id,
                          payments,
                          tipUsd,
                          tipBs,
                          tipChannelId,
                          receiptUploads,
                        );
                        if (ok !== false) {
                          setCheckoutOpen(false);
                          resetCheckoutState();
                        }
                      } finally {
                        setCheckoutBusy(false);
                      }
                    }}
                    onConfirmDebt={async (debtNote) => {
                      if (checkoutBusy) return;
                      setCheckoutBusy(true);
                      try {
                        const ok = await onCloseTabAsDebt(activeTab.id, debtNote);
                        if (ok !== false) {
                          setCheckoutOpen(false);
                          resetCheckoutState();
                        }
                      } finally {
                        setCheckoutBusy(false);
                      }
                    }}
                  />
                </>
              )}
            </div>
          );
        })()}
      </BottomSheet>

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

interface SplitLineInfo {
  lineKey: string;
  productId: string;
  nombre: string;
  cantidad: number;
  unitUsd: number;
  removed?: string[];
  extras?: Array<{ label: string }>;
  mixerLabel?: string;
  note?: string;
}

interface SplitTabFormProps {
  lines: ReadonlyArray<SplitLineInfo>;
  otherTabs: OpenTab[];
  bcvRate: number;
  preselectLineKey?: string;
  onCancel: () => void;
  onConfirmSplit: (
    moves: ReadonlyArray<{ lineKey: string; quantity: number }>,
    target: { kind: 'existing'; tabId: string } | { kind: 'new'; name: string },
  ) => void;
}

function SplitTabForm({
  lines,
  otherTabs,
  bcvRate,
  preselectLineKey,
  onCancel,
  onConfirmSplit,
}: SplitTabFormProps) {
  const [selectedMap, setSelectedMap] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    if (preselectLineKey) {
      const found = lines.find((l) => l.lineKey === preselectLineKey);
      if (found && found.cantidad > 0) {
        initial[found.lineKey] = 1;
      }
    }
    return initial;
  });

  const [destChoice, setDestChoice] = useState<string>(otherTabs[0]?.id ?? '__new__');
  const [newSplitName, setNewSplitName] = useState('Cuenta separada');

  const setItemMoveQty = (lineKey: string, maxQty: number, next: number) => {
    const clamped = Math.max(0, Math.min(maxQty, next));
    setSelectedMap((prev) => ({ ...prev, [lineKey]: clamped }));
  };

  const summary = useMemo(() => {
    let units = 0;
    let usd = 0;
    const moves: Array<{ lineKey: string; quantity: number }> = [];
    for (const line of lines) {
      const q = selectedMap[line.lineKey] ?? 0;
      if (q > 0) {
        units += q;
        usd = round2(usd + round2(line.unitUsd * q));
        moves.push({ lineKey: line.lineKey, quantity: q });
      }
    }
    return { units, usd, bs: usdToBs(usd, bcvRate), moves };
  }, [lines, selectedMap, bcvRate]);

  return (
    <div className="form-stack">
      <div className="field-group">
        <span className="field-label">Elige qué productos y cantidades mover</span>
        <div className="order-lines" style={{ gap: 7 }}>
          {lines.map((line) => {
            const qty = selectedMap[line.lineKey] ?? 0;
            const modParts = [
              line.mixerLabel ? `Con ${line.mixerLabel}` : '',
              line.removed && line.removed.length > 0 ? `Sin ${line.removed.join(', ')}` : '',
              line.extras && line.extras.length > 0
                ? `+ ${line.extras.map((e) => e.label).join(', ')}`
                : '',
              line.note ? line.note : '',
            ].filter(Boolean);
            return (
              <div
                key={line.lineKey}
                id={`split-row-${line.lineKey}`}
                className={`split-item-row ${qty > 0 ? 'selected' : ''}`}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: '0.9rem', fontWeight: 700 }}>{line.nombre}</div>
                  {modParts.length > 0 && (
                    <div style={{ fontSize: '0.73rem', color: 'var(--accent-strong)', marginTop: 1 }}>
                      {modParts.join(' · ')}
                    </div>
                  )}
                  <div className="tabular" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    En cuenta: {line.cantidad} · {formatUsd(line.unitUsd)} c/u
                  </div>
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <div className="qty-stepper">
                    <button
                      type="button"
                      id={`split-minus-${line.lineKey}`}
                      className="qty-btn"
                      style={{ width: 34, height: 34 }}
                      onClick={() => setItemMoveQty(line.lineKey, line.cantidad, qty - 1)}
                      aria-label={`Restar ${line.nombre} a mover`}
                    >
                      −
                    </button>
                    <span className="qty-value tabular" id={`split-val-${line.lineKey}`}>
                      {qty}
                    </span>
                    <button
                      type="button"
                      id={`split-plus-${line.lineKey}`}
                      className="qty-btn plus"
                      style={{ width: 34, height: 34 }}
                      onClick={() => setItemMoveQty(line.lineKey, line.cantidad, qty + 1)}
                      aria-label={`Sumar ${line.nombre} a mover`}
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    id={`split-all-${line.lineKey}`}
                    className="btn btn-xs btn-ghost"
                    onClick={() =>
                      setItemMoveQty(
                        line.lineKey,
                        line.cantidad,
                        qty === line.cantidad ? 0 : line.cantidad,
                      )
                    }
                  >
                    {qty === line.cantidad ? '0' : 'Todo'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live summary of items being moved */}
      <div className="card-elevated tabular" id="split-summary-box">
        <div className="kv-row" style={{ paddingTop: 0 }}>
          <span className="kv-label">Seleccionado ({summary.units} uds)</span>
          <span className="kv-value">
            {formatUsd(summary.usd)} · {formatBs(summary.bs)}
          </span>
        </div>
      </div>

      {/* Destination */}
      <div className="field-group">
        <span className="field-label">Mover a</span>
        <div className="payment-wrap-chips">
          {otherTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              id={`split-dest-${t.id}`}
              className={`filter-chip ${destChoice === t.id ? 'active' : ''}`}
              onClick={() => setDestChoice(t.id)}
            >
              {t.nombre}
            </button>
          ))}
          <button
            type="button"
            id="split-dest-new"
            className={`filter-chip ${destChoice === '__new__' ? 'active' : ''}`}
            onClick={() => setDestChoice('__new__')}
          >
            + Nueva cuenta
          </button>
        </div>
      </div>

      {destChoice === '__new__' && (
        <div className="field-group">
          <label className="field-label" htmlFor="split-new-name">
            Nombre de la nueva cuenta
          </label>
          <input
            id="split-new-name"
            type="text"
            className="field-input"
            value={newSplitName}
            onChange={(e) => setNewSplitName(e.target.value)}
            maxLength={32}
          />
        </div>
      )}

      <div className="collector-sticky-cta">
        <div className="form-row-2">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancelar
          </button>
          <button
            type="button"
            id="btn-confirm-split"
            className="btn btn-primary"
            disabled={summary.units === 0 || (destChoice === '__new__' && !newSplitName.trim())}
            onClick={() =>
              onConfirmSplit(
                summary.moves,
                destChoice === '__new__'
                  ? { kind: 'new', name: newSplitName.trim() }
                  : { kind: 'existing', tabId: destChoice },
              )
            }
          >
            Mover {summary.units} uds
          </button>
        </div>
      </div>
    </div>
  );
}
