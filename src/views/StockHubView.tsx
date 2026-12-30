import { useMemo, useState } from 'react';
import { BottomSheet } from '../components/BottomSheet';
import { IconAlert, IconCheck, IconPlus, IconSearch, IconTrash } from '../components/Icons';
import { SearchInput } from '../components/SearchInput';
import { getLinkedProductsForStockItem, getStockTrackingMode } from '../data/inventory.ts';
import type {
  EffectivePermissions,
  InternalConsumptionCategory,
  Product,
  ProductOptionGroup,
  StockArea,
  StockItem,
  StockProductLink,
  StockTrackingMode,
} from '../types.ts';
import { normalizeText, parseDecimalInput, round2 } from '../utils/format.ts';
import { InventarioView } from './InventarioView';

interface StockHubViewProps {
  permissions: EffectivePermissions;
  products: Product[];
  stockItems: StockItem[];
  bcvRate: number;
  hasPendingV2Upgrade?: boolean;
  onSyncV2Catalog?: () => void;
  onOpenMenuCurator?: () => void;
  onAddProduct: (data: Omit<Product, 'id' | 'usageCount'>) => void;
  onUpdateProduct: (id: string, data: Omit<Product, 'id' | 'usageCount'>) => void;
  onUpdateProductOptions?: (productId: string, optionGroups: ProductOptionGroup[]) => void;
  onDeleteProduct: (productId: string) => void;
  onAdjustStock: (productId: string, delta: number) => void;
  onSetStock: (productId: string, nextStock: number) => void;
  onToggleProductAvailable: (productId: string) => void;
  onSaveStockItem: (item: StockItem) => void;
  onDeleteStockItem: (itemId: string) => void;
  onLogWaste: (payload: {
    area: 'barra' | 'cocina' | 'empaques';
    itemName: string;
    quantity: number;
    unit: string;
    reason: string;
    note?: string;
    stockItemId?: string;
    productId?: string;
  }) => void;
  onLogInternalConsumption: (payload: {
    category: InternalConsumptionCategory;
    itemName: string;
    quantity: number;
    note?: string;
    stockItemId?: string;
    productId?: string;
  }) => void;
}

type HubTab = 'menu' | 'cocina' | 'botellas' | 'empaques';
type StockFilter = 'all' | 'low' | 'toggle';

interface SearchableInventoryEntry {
  key: string;
  kind: 'product' | 'stock';
  id: string;
  nombre: string;
  meta: string;
  area: 'barra' | 'cocina' | 'empaques';
  unit: string;
  stock: number;
  isToggle: boolean;
}

const WASTE_REASONS = [
  'Botella partida',
  'Congelada / mala',
  'Quemado en cocina',
  'Devuelto por cliente',
  'Vencido / dañado',
  'Error de preparación',
  'Otro',
];

export function StockHubView({
  permissions,
  products,
  stockItems,
  bcvRate,
  hasPendingV2Upgrade = false,
  onSyncV2Catalog,
  onOpenMenuCurator,
  onAddProduct,
  onUpdateProduct,
  onUpdateProductOptions,
  onDeleteProduct,
  onAdjustStock,
  onSetStock,
  onToggleProductAvailable,
  onSaveStockItem,
  onDeleteStockItem,
  onLogWaste,
  onLogInternalConsumption,
}: StockHubViewProps) {
  const allowedTabs = useMemo<HubTab[]>(() => {
    const tabs: HubTab[] = [];
    if (permissions.isAdmin || permissions.canManageBarStock || permissions.canManageKitchenStock) {
      tabs.push('menu');
    }
    if (permissions.canManageKitchenStock) tabs.push('cocina');
    if (permissions.canManageBarStock) tabs.push('botellas');
    if (permissions.canManageEmpaques) tabs.push('empaques');
    return tabs.length > 0 ? tabs : ['menu'];
  }, [permissions]);

  const [selectedTab, setSelectedTab] = useState<HubTab>(allowedTabs[0] ?? 'menu');
  const activeTab: HubTab = allowedTabs.includes(selectedTab)
    ? selectedTab
    : (allowedTabs[0] ?? 'menu');

  const [stockSearch, setStockSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');

  // Manual Stock Item Form Sheet
  const [formOpen, setFormOpen] = useState(false);
  const [formArea, setFormArea] = useState<StockArea>('cocina');
  const [editingItem, setEditingItem] = useState<StockItem | null>(null);
  const [nombre, setNombre] = useState('');
  const [unidad, setUnidad] = useState('uds');
  const [stockRaw, setStockRaw] = useState('0');
  const [minRaw, setMinRaw] = useState('3');
  const [trackingMode, setTrackingMode] = useState<StockTrackingMode>('counted');
  const [linkedProducts, setLinkedProducts] = useState<StockProductLink[]>([]);
  const [linkSearch, setLinkSearch] = useState('');
  const [linkQtyRaw, setLinkQtyRaw] = useState('1');
  const [serviceOnly, setServiceOnly] = useState(false);

  // Quick Waste / Internal Consumption Sheet (with active searchable picker)
  const [logMode, setLogMode] = useState<'waste' | 'internal' | null>(null);
  const [logSearchQuery, setLogSearchQuery] = useState('');
  const [logTargetName, setLogTargetName] = useState('');
  const [logTargetStockId, setLogTargetStockId] = useState<string | undefined>(undefined);
  const [logTargetProductId, setLogTargetProductId] = useState<string | undefined>(undefined);
  const [logTargetArea, setLogTargetArea] = useState<'barra' | 'cocina' | 'empaques'>('barra');
  const [logTargetUnit, setLogTargetUnit] = useState('uds');
  const [logTargetCurrentStock, setLogTargetCurrentStock] = useState<number | null>(null);
  const [logTargetIsToggle, setLogTargetIsToggle] = useState(false);
  const [logQty, setLogQty] = useState('1');
  const [logReason, setLogReason] = useState(WASTE_REASONS[0]);
  const [logCategory, setLogCategory] = useState<InternalConsumptionCategory>('jefe');
  const [logNote, setLogNote] = useState('');

  // Menu products filtered by station when role is strictly Cocinero or Bartender
  const roleProducts = useMemo(() => {
    if (permissions.isAdmin) return products;
    if (permissions.canManageKitchenStock && !permissions.canManageBarStock) {
      return products.filter((p) => p.station === 'cocina');
    }
    if (permissions.canManageBarStock && !permissions.canManageKitchenStock) {
      return products.filter((p) => p.station !== 'cocina');
    }
    return products;
  }, [products, permissions]);

  const sortedProductsForLinking = useMemo(() => {
    const q = normalizeText(linkSearch);
    return [...products]
      .filter((p) => !q || normalizeText(p.nombre).includes(q) || normalizeText(p.categoria).includes(q))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [products, linkSearch]);

  const searchableLogEntries = useMemo<SearchableInventoryEntry[]>(() => {
    const entries: SearchableInventoryEntry[] = [];
    for (const p of products) {
      entries.push({
        key: `prod:${p.id}`,
        kind: 'product',
        id: p.id,
        nombre: p.nombre,
        meta: `${p.categoria} · Stock: ${p.stock}`,
        area: p.station === 'cocina' ? 'cocina' : 'barra',
        unit: 'uds',
        stock: p.stock,
        isToggle: false,
      });
    }
    for (const s of stockItems) {
      const isToggle = getStockTrackingMode(s) === 'toggle';
      const areaLabel = s.area === 'botellas' ? 'Barra' : s.area === 'cocina' ? 'Cocina' : 'Empaques';
      entries.push({
        key: `stk:${s.id}`,
        kind: 'stock',
        id: s.id,
        nombre: s.nombre,
        meta: isToggle
          ? `Insumo ${areaLabel} · ${s.available ? 'Hay (ON)' : 'OFF'}`
          : `Insumo ${areaLabel} · ${s.stock} ${s.unidad}`,
        area: s.area === 'botellas' ? 'barra' : s.area,
        unit: s.unidad,
        stock: s.stock,
        isToggle,
      });
    }
    return entries.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [products, stockItems]);

  const filteredLogMatches = useMemo(() => {
    if (logTargetProductId || logTargetStockId) return [];
    const q = normalizeText(logSearchQuery);
    if (!q) return searchableLogEntries.slice(0, 8);
    return searchableLogEntries
      .filter((e) => normalizeText(e.nombre).includes(q) || normalizeText(e.meta).includes(q))
      .slice(0, 10);
  }, [searchableLogEntries, logSearchQuery, logTargetProductId, logTargetStockId]);

  const areaItems = useMemo(() => {
    if (activeTab === 'menu') return [];
    const q = normalizeText(stockSearch);
    return stockItems
      .filter((item) => {
        if (item.area !== activeTab) return false;
        const mode = getStockTrackingMode(item);
        if (stockFilter === 'toggle' && mode !== 'toggle') return false;
        if (stockFilter === 'low') {
          const isAlert =
            !item.available || (mode === 'counted' && item.stock <= item.stockMinimo);
          if (!isAlert) return false;
        }
        if (q && !normalizeText(item.nombre).includes(q)) return false;
        return true;
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [stockItems, activeTab, stockSearch, stockFilter]);

  const allowedStockAreas = useMemo<StockArea[]>(() => {
    const areas: StockArea[] = [];
    if (permissions.canManageKitchenStock) areas.push('cocina');
    if (permissions.canManageBarStock) areas.push('botellas');
    if (permissions.canManageEmpaques) areas.push('empaques');
    return areas;
  }, [permissions]);

  const openCreateStock = (forcedArea?: StockArea) => {
    const targetArea: StockArea =
      forcedArea ??
      (activeTab !== 'menu'
        ? activeTab
        : allowedStockAreas[0] ?? 'cocina');
    setEditingItem(null);
    setFormArea(targetArea);
    setNombre('');
    setUnidad(targetArea === 'botellas' ? 'botellas' : targetArea === 'cocina' ? 'porciones' : 'uds');
    setStockRaw(targetArea === 'botellas' ? '1' : '20');
    setMinRaw(targetArea === 'botellas' ? '1' : '5');
    setTrackingMode(targetArea === 'botellas' ? 'toggle' : 'counted');
    setLinkedProducts([]);
    setLinkSearch('');
    setLinkQtyRaw('1');
    setServiceOnly(false);
    setFormOpen(true);
  };

  const openEditStock = (item: StockItem) => {
    setEditingItem(item);
    setFormArea(item.area);
    setNombre(item.nombre);
    setUnidad(item.unidad);
    setStockRaw(String(item.stock));
    setMinRaw(String(item.stockMinimo));
    setTrackingMode(getStockTrackingMode(item));
    setLinkedProducts(item.linkedProducts ? [...item.linkedProducts] : []);
    setLinkSearch('');
    setLinkQtyRaw('1');
    setServiceOnly(Boolean(item.serviceOnly));
    setFormOpen(true);
  };

  const toggleProductLink = (productId: string) => {
    const parsedQty = parseDecimalInput(linkQtyRaw);
    const safeQty =
      trackingMode === 'toggle'
        ? 1
        : Number.isFinite(parsedQty) && parsedQty > 0
          ? round2(parsedQty)
          : 1;
    setLinkedProducts((prev) => {
      const exists = prev.some((l) => l.productId === productId);
      if (exists) return prev.filter((l) => l.productId !== productId);
      return [...prev, { productId, qty: safeQty }];
    });
  };

  const handleSaveStockForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nombre.trim();
    if (!cleanName) return;
    const parsedStock = Math.max(0, round2(parseDecimalInput(stockRaw) || 0));
    const parsedMin = Math.max(0, round2(parseDecimalInput(minRaw) || 0));
    const area: StockArea = editingItem?.area ?? formArea;
    const payload: StockItem = {
      id: editingItem?.id ?? `stk_${area}_${Date.now().toString(36)}`,
      area,
      nombre: cleanName,
      unidad: unidad.trim() || 'uds',
      stock: trackingMode === 'toggle' ? (editingItem?.stock ?? 1) : parsedStock,
      stockMinimo: trackingMode === 'toggle' ? 1 : parsedMin,
      available: editingItem
        ? editingItem.available
        : trackingMode === 'toggle'
          ? true
          : parsedStock > 0,
      trackingMode,
      ...(linkedProducts.length > 0 ? { linkedProducts } : {}),
      ...(area === 'botellas' && serviceOnly ? { serviceOnly: true } : {}),
      updatedAt: new Date().toISOString(),
    };
    onSaveStockItem(payload);
    setFormOpen(false);
  };

  const selectLogEntry = (entry: SearchableInventoryEntry) => {
    setLogTargetName(entry.nombre);
    setLogSearchQuery(entry.nombre);
    setLogTargetProductId(entry.kind === 'product' ? entry.id : undefined);
    setLogTargetStockId(entry.kind === 'stock' ? entry.id : undefined);
    setLogTargetArea(entry.area);
    setLogTargetUnit(entry.unit);
    setLogTargetCurrentStock(entry.stock);
    setLogTargetIsToggle(entry.isToggle);
    setLogReason(entry.area === 'cocina' ? 'Quemado en cocina' : 'Botella partida');
  };

  const clearLogSelection = () => {
    setLogTargetProductId(undefined);
    setLogTargetStockId(undefined);
    setLogTargetCurrentStock(null);
    setLogTargetIsToggle(false);
    setLogTargetName('');
    setLogSearchQuery('');
  };

  const openWasteForStock = (item: StockItem) => {
    const isToggle = getStockTrackingMode(item) === 'toggle';
    setLogTargetName(item.nombre);
    setLogSearchQuery(item.nombre);
    setLogTargetStockId(item.id);
    setLogTargetProductId(undefined);
    setLogTargetArea(item.area === 'botellas' ? 'barra' : item.area);
    setLogTargetUnit(item.unidad);
    setLogTargetCurrentStock(item.stock);
    setLogTargetIsToggle(isToggle);
    setLogQty('1');
    setLogReason(item.area === 'cocina' ? 'Quemado en cocina' : 'Botella partida');
    setLogNote('');
    setLogMode('waste');
  };

  const openInternalForStock = (item: StockItem) => {
    const isToggle = getStockTrackingMode(item) === 'toggle';
    setLogTargetName(item.nombre);
    setLogSearchQuery(item.nombre);
    setLogTargetStockId(item.id);
    setLogTargetProductId(undefined);
    setLogTargetArea(item.area === 'botellas' ? 'barra' : item.area);
    setLogTargetUnit(item.unidad);
    setLogTargetCurrentStock(item.stock);
    setLogTargetIsToggle(isToggle);
    setLogQty('1');
    setLogCategory('jefe');
    setLogNote('');
    setLogMode('internal');
  };

  const parsedLogQty = (() => {
    const parsed = parseDecimalInput(logQty);
    if (!Number.isFinite(parsed) || parsed <= 0) return 1;
    return logTargetStockId ? round2(parsed) : Math.max(1, Math.floor(parsed));
  })();

  const handleSubmitLog = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedName = (logTargetName || logSearchQuery).trim();
    if (!resolvedName) return;
    if (logMode === 'waste') {
      onLogWaste({
        area: logTargetArea,
        itemName: resolvedName,
        quantity: parsedLogQty,
        unit: logTargetUnit || 'uds',
        reason: logReason,
        note: logNote.trim() || undefined,
        stockItemId: logTargetStockId,
        productId: logTargetProductId,
      });
    } else if (logMode === 'internal') {
      onLogInternalConsumption({
        category: logCategory,
        itemName: resolvedName,
        quantity: parsedLogQty,
        note: logNote.trim() || undefined,
        stockItemId: logTargetStockId,
        productId: logTargetProductId,
      });
    }
    setLogMode(null);
  };

  const tabLabels: Record<HubTab, string> = {
    menu: 'Menú',
    cocina: 'Cocina',
    botellas: 'Barra',
    empaques: 'Empaques',
  };

  return (
    <div className="view-section">
      {/* Row 1: Prominent Area Navigation Tabs */}
      <div
        className="segmented"
        role="tablist"
        aria-label="Áreas de inventario"
        style={{
          gridTemplateColumns: `repeat(${allowedTabs.length}, minmax(0, 1fr))`,
        }}
      >
        {allowedTabs.map((tab) => {
          const count =
            tab === 'menu'
              ? roleProducts.length
              : stockItems.filter((s) => s.area === tab).length;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              id={`stock-tab-${tab}`}
              aria-selected={activeTab === tab}
              className={`segmented-btn tabular ${activeTab === tab ? 'active' : ''}`}
              onClick={() => setSelectedTab(tab)}
            >
              {tabLabels[tab]} ({count})
            </button>
          );
        })}
      </div>

      {/* Row 2: Dedicated Quick Actions Bar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {allowedStockAreas.length > 0 && (
          <button
            type="button"
            id="btn-add-stock-item-quick"
            className="btn btn-sm btn-primary"
            onClick={() => openCreateStock()}
          >
            <IconPlus size={15} />
            <span>Nuevo insumo DIY</span>
          </button>
        )}
        <button
          type="button"
          id="btn-quick-waste-log"
          className="btn btn-sm btn-danger"
          onClick={() => {
            clearLogSelection();
            setLogTargetArea(
              activeTab === 'cocina' ? 'cocina' : activeTab === 'empaques' ? 'empaques' : 'barra',
            );
            setLogTargetUnit('uds');
            setLogQty('1');
            setLogNote('');
            setLogMode('waste');
          }}
        >
          <IconAlert size={14} />
          <span>Merma / Dañado</span>
        </button>
        <button
          type="button"
          id="btn-quick-internal-log"
          className="btn btn-sm btn-secondary"
          onClick={() => {
            clearLogSelection();
            setLogTargetArea('barra');
            setLogTargetUnit('uds');
            setLogQty('1');
            setLogCategory('jefe');
            setLogNote('');
            setLogMode('internal');
          }}
        >
          + Consumo interno
        </button>
      </div>

      {/* One-tap Starter Catalog & Kitchen/Bar Stock Upgrade Banner (Admin only) */}
      {permissions.isAdmin && hasPendingV2Upgrade && onSyncV2Catalog && (
        <div
          className="banner warn"
          id="stock-v2-upgrade-banner"
          style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}
        >
          <span style={{ fontSize: '0.84rem' }}>
            Hay Tobos por rondas e insumos base de Cocina/Barra listos para cargar (100% editables).
          </span>
          <button
            type="button"
            id="btn-stock-sync-v2"
            className="btn btn-xs btn-primary"
            onClick={onSyncV2Catalog}
          >
            Cargar base ahora
          </button>
        </div>
      )}

      {/* Menu Products Tab (with 1-tap ON/OFF availability switch + DIY link pills) */}
      {activeTab === 'menu' && (
        <InventarioView
          products={roleProducts}
          stockItems={stockItems}
          bcvRate={bcvRate}
          canEditCatalog={permissions.isAdmin}
          canEditOptions={permissions.canManageKitchenStock || permissions.canManageBarStock}
          canManageKitchenStock={permissions.canManageKitchenStock}
          canManageBarStock={permissions.canManageBarStock}
          canManageEmpaques={permissions.canManageEmpaques}
          onAddProduct={onAddProduct}
          onUpdateProduct={onUpdateProduct}
          onUpdateProductOptions={onUpdateProductOptions}
          onSaveStockItem={allowedStockAreas.length > 0 ? onSaveStockItem : undefined}
          onOpenMenuCurator={onOpenMenuCurator}
          onDeleteProduct={onDeleteProduct}
          onAdjustStock={onAdjustStock}
          onSetStock={onSetStock}
          onToggleAvailable={onToggleProductAvailable}
          onReportWaste={(prod) => {
            setLogTargetName(prod.nombre);
            setLogSearchQuery(prod.nombre);
            setLogTargetProductId(prod.id);
            setLogTargetStockId(undefined);
            setLogTargetArea(prod.station === 'cocina' ? 'cocina' : 'barra');
            setLogTargetUnit('uds');
            setLogTargetCurrentStock(prod.stock);
            setLogTargetIsToggle(false);
            setLogQty('1');
            setLogReason(prod.station === 'cocina' ? 'Quemado en cocina' : 'Congelada / mala');
            setLogNote('');
            setLogMode('waste');
          }}
          onReportInternal={(prod) => {
            setLogTargetName(prod.nombre);
            setLogSearchQuery(prod.nombre);
            setLogTargetProductId(prod.id);
            setLogTargetStockId(undefined);
            setLogTargetArea(prod.station === 'cocina' ? 'cocina' : 'barra');
            setLogTargetUnit('uds');
            setLogTargetCurrentStock(prod.stock);
            setLogTargetIsToggle(false);
            setLogQty('1');
            setLogCategory('jefe');
            setLogNote('');
            setLogMode('internal');
          }}
        />
      )}

      {/* DIY Role Stock Tabs: Cocina / Barra / Empaques */}
      {activeTab !== 'menu' && (
        <>
          <div className="section-header" style={{ gap: 8, flexWrap: 'wrap' }}>
            <div>
              <h2 className="section-title">
                {activeTab === 'cocina'
                  ? 'Insumos de Cocina'
                  : activeTab === 'botellas'
                    ? 'Insumos de Barra'
                    : 'Empaques y Papelería'}
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {activeTab === 'cocina'
                  ? 'Vincula carne, pollo plancha, pollo crispy, tenders, papas, panes o tequeños para descontar al enviar la ronda.'
                  : activeTab === 'botellas'
                    ? 'Usa "Hay / No hay" (limón, parchita, botellas, refresco) para apagar productos en cascada.'
                    : 'Bolsas, porta hamburguesas y servilletas vinculables a platos.'}
              </p>
            </div>
            <button
              type="button"
              id="btn-add-stock-item"
              className="btn btn-sm btn-primary"
              onClick={() => openCreateStock(activeTab)}
            >
              <IconPlus size={16} />
              <span>Nuevo insumo</span>
            </button>
          </div>

          <SearchInput
            id="stock-search-input"
            value={stockSearch}
            onChange={setStockSearch}
            placeholder="Buscar insumo..."
          />

          <div className="chips-scroll" role="group" aria-label="Filtrar insumos">
            {(
              [
                ['all', 'Todos'],
                ['low', 'Bajo / Apagado'],
                ['toggle', 'Solo Hay / No hay'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`filter-chip ${stockFilter === key ? 'active' : ''}`}
                onClick={() => setStockFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {areaItems.length === 0 ? (
            <div className="empty-state">
              <h3 className="empty-state-title">
                {stockSearch || stockFilter !== 'all'
                  ? 'Sin resultados para este filtro'
                  : 'Sin insumos creados aún'}
              </h3>
              <button
                type="button"
                className="btn btn-primary"
                style={{ marginTop: 6 }}
                onClick={() => openCreateStock(activeTab)}
              >
                <IconPlus size={17} />
                <span>
                  {activeTab === 'cocina'
                    ? 'Agregar insumo de cocina'
                    : activeTab === 'botellas'
                      ? 'Agregar insumo de barra'
                      : 'Agregar empaque'}
                </span>
              </button>
            </div>
          ) : (
            <div className="inventory-grid">
              {areaItems.map((item) => {
                const mode = getStockTrackingMode(item);
                const isToggle = mode === 'toggle';
                const isOut = !item.available || (!isToggle && item.stock === 0);
                const isLow =
                  !isToggle && item.available && item.stock > 0 && item.stock <= item.stockMinimo;
                const linkedList = getLinkedProductsForStockItem(item, products);

                return (
                  <article
                    key={item.id}
                    className={`inv-card ${isOut ? 'is-out' : isLow ? 'is-low' : ''}`}
                  >
                    <div className="inv-card-top">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.96rem' }}>{item.nombre}</strong>
                          <span className={`status-pill ${isToggle ? 'neutral' : 'ok'}`}>
                            {isToggle ? 'Hay / No hay' : 'Contado'}
                          </span>
                          {item.serviceOnly && (
                            <span className="status-pill neutral">Solo servicio</span>
                          )}
                        </div>
                        {isToggle ? (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                            {linkedList.length > 0
                              ? item.available
                                ? `Activo · apaga ${linkedList.length} producto${linkedList.length === 1 ? '' : 's'} al pasar a OFF`
                                : `OFF · bloqueando ${linkedList.length} producto${linkedList.length === 1 ? '' : 's'} en Comanda y QR`
                              : 'Sin productos vinculados aún'}
                          </div>
                        ) : (
                          <div className="tabular" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                            Stock: <strong>{item.stock}</strong> {item.unidad} · Mín: {item.stockMinimo}
                            {item.stock === 0 && (
                              <span style={{ color: 'var(--accent-strong)', marginLeft: 6 }}>
                                (alerta sin bloquear)
                              </span>
                            )}
                          </div>
                        )}
                        {linkedList.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                            {linkedList.slice(0, 6).map((l) => (
                              <span key={l.productId} className="status-pill neutral tabular" style={{ fontSize: '0.7rem' }}>
                                {l.nombre}
                                {!isToggle ? ` (−${l.qty})` : ''}
                              </span>
                            ))}
                            {linkedList.length > 6 && (
                              <span className="status-pill neutral" style={{ fontSize: '0.7rem' }}>
                                +{linkedList.length - 6} más
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className={`toggle-pill ${item.available ? 'on' : ''}`}
                        onClick={() =>
                          onSaveStockItem({
                            ...item,
                            available: !item.available,
                            updatedAt: new Date().toISOString(),
                          })
                        }
                        aria-pressed={item.available}
                        title="Cambiar disponibilidad"
                      >
                        {item.available ? 'Hay' : 'OFF'}
                      </button>
                    </div>

                    <div className="stock-quick-row">
                      {!isToggle && (
                        <>
                          <div
                            className="stock-joined-stepper"
                            role="group"
                            aria-label={`Ajustar cantidad de ${item.nombre}`}
                          >
                            <button
                              type="button"
                              className="stock-stepper-btn tabular"
                              onClick={() =>
                                onSaveStockItem({
                                  ...item,
                                  stock: Math.max(0, round2(item.stock - 1)),
                                  updatedAt: new Date().toISOString(),
                                })
                              }
                              aria-label={`Restar 1 ${item.nombre}`}
                            >
                              −1
                            </button>
                            <span className="stock-stepper-val tabular">{item.stock}</span>
                            <button
                              type="button"
                              className="stock-stepper-btn plus tabular"
                              onClick={() =>
                                onSaveStockItem({
                                  ...item,
                                  stock: round2(item.stock + 1),
                                  available: true,
                                  updatedAt: new Date().toISOString(),
                                })
                              }
                              aria-label={`Sumar 1 ${item.nombre}`}
                            >
                              +1
                            </button>
                          </div>
                          <button
                            type="button"
                            className="stock-ghost-pill tabular"
                            onClick={() =>
                              onSaveStockItem({
                                ...item,
                                stock: round2(item.stock + 10),
                                available: true,
                                updatedAt: new Date().toISOString(),
                              })
                            }
                          >
                            +10
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="stock-ghost-pill danger"
                        onClick={() => openWasteForStock(item)}
                      >
                        <IconAlert size={13} />
                        <span>Merma</span>
                      </button>
                      <button
                        type="button"
                        className="stock-ghost-pill"
                        onClick={() => openInternalForStock(item)}
                      >
                        Interno
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost"
                        onClick={() => openEditStock(item)}
                      >
                        Editar
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Create/Edit DIY Stock Item Sheet (searchable multi-product linker) */}
      <BottomSheet
        open={formOpen}
        title={editingItem ? 'Editar insumo' : 'Nuevo insumo'}
        onClose={() => setFormOpen(false)}
        id="stock-item-form-sheet"
        variant="drawer"
      >
        <form className="form-stack" onSubmit={handleSaveStockForm}>
          {!editingItem && allowedStockAreas.length > 1 && (
            <div className="field-group">
              <span className="field-label">Área</span>
              <div
                className="segmented"
                style={{ gridTemplateColumns: `repeat(${allowedStockAreas.length}, minmax(0, 1fr))` }}
              >
                {allowedStockAreas.map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={`segmented-btn ${formArea === a ? 'active' : ''}`}
                    onClick={() => {
                      setFormArea(a);
                      setTrackingMode(a === 'botellas' ? 'toggle' : 'counted');
                      setUnidad(a === 'botellas' ? 'botellas' : a === 'cocina' ? 'porciones' : 'uds');
                    }}
                  >
                    {a === 'botellas' ? 'Barra' : a === 'cocina' ? 'Cocina' : 'Empaques'}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="field-group">
            <label className="field-label" htmlFor="stock-name-input">
              Nombre
            </label>
            <input
              id="stock-name-input"
              type="text"
              className="field-input"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder={
                formArea === 'cocina'
                  ? 'Ej. Pollo crispy, Pollo plancha, Tenders, Pan brioche…'
                  : formArea === 'botellas'
                    ? 'Ej. Limón, Parchita, Ron blanco, Refresco…'
                    : 'Ej. Bolsa para llevar, Porta papas…'
              }
              required
            />
          </div>

          <div className="field-group">
            <span className="field-label">Tipo de control</span>
            <div className="segmented">
              <button
                type="button"
                id="stock-mode-counted"
                className={`segmented-btn ${trackingMode === 'counted' ? 'active' : ''}`}
                onClick={() => setTrackingMode('counted')}
              >
                Contado (descuenta)
              </button>
              <button
                type="button"
                id="stock-mode-toggle"
                className={`segmented-btn ${trackingMode === 'toggle' ? 'active' : ''}`}
                onClick={() => setTrackingMode('toggle')}
              >
                Hay / No hay (OFF cascada)
              </button>
            </div>
          </div>

          {trackingMode === 'counted' && (
            <>
              <div className="form-row-2">
                <div className="field-group">
                  <label className="field-label" htmlFor="stock-qty-input">
                    Cantidad actual
                  </label>
                  <input
                    id="stock-qty-input"
                    type="text"
                    inputMode="decimal"
                    className="field-input tabular"
                    value={stockRaw}
                    onChange={(e) => setStockRaw(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="stock-min-input">
                    Mínimo (alerta)
                  </label>
                  <input
                    id="stock-min-input"
                    type="text"
                    inputMode="decimal"
                    className="field-input tabular"
                    value={minRaw}
                    onChange={(e) => setMinRaw(e.target.value)}
                  />
                </div>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="stock-unit-input">
                  Unidad
                </label>
                <input
                  id="stock-unit-input"
                  type="text"
                  className="field-input"
                  value={unidad}
                  onChange={(e) => setUnidad(e.target.value)}
                  placeholder="uds, porciones, botellas, kg…"
                />
              </div>
            </>
          )}

          {/* Searchable Multi-Product Linker */}
          <div className="card-elevated form-stack" style={{ gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span className="field-label" style={{ marginBottom: 0 }}>
                {trackingMode === 'toggle'
                  ? 'Productos que se apagan si pones OFF'
                  : 'Se descuenta al vender (DIY)'}
              </span>
              {trackingMode === 'counted' && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.75rem' }}>
                  <span>Desc.:</span>
                  <input
                    id="stock-link-qty"
                    type="text"
                    inputMode="decimal"
                    className="field-input tabular"
                    style={{ width: 56, minHeight: 30, padding: '0 6px', textAlign: 'center' }}
                    value={linkQtyRaw}
                    onChange={(e) => setLinkQtyRaw(e.target.value)}
                    aria-label="Cantidad descontada por venta"
                  />
                </label>
              )}
            </div>

            {linkedProducts.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {linkedProducts.map((link) => {
                  const prodName =
                    products.find((p) => p.id === link.productId)?.nombre ?? link.productId;
                  return (
                    <button
                      key={link.productId}
                      type="button"
                      className="filter-chip active tabular"
                      onClick={() =>
                        setLinkedProducts((prev) =>
                          prev.filter((item) => item.productId !== link.productId),
                        )
                      }
                      title="Toca para quitar vínculo"
                    >
                      {prodName}
                      {trackingMode === 'counted' ? ` (−${link.qty})` : ''} ×
                    </button>
                  );
                })}
              </div>
            )}

            <input
              id="stock-link-search"
              type="search"
              className="field-input"
              value={linkSearch}
              onChange={(e) => setLinkSearch(e.target.value)}
              placeholder="Buscar producto para vincular (ej. hamburguesa, tender, mojito)…"
            />

            <div
              className="form-stack"
              style={{ gap: 4, maxHeight: 165, overflowY: 'auto', paddingRight: 2 }}
            >
              {sortedProductsForLinking.slice(0, 14).map((p) => {
                const isLinked = linkedProducts.some((l) => l.productId === p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`btn btn-xs ${isLinked ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ justifyContent: 'space-between', textAlign: 'left', minHeight: 34 }}
                    onClick={() => toggleProductLink(p.id)}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {isLinked ? '✓ ' : '+ '}
                      {p.nombre}
                    </span>
                    <span style={{ opacity: 0.72, fontSize: '0.7rem' }}>{p.categoria}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {formArea === 'botellas' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem', fontWeight: 700 }}>
              <input
                type="checkbox"
                checked={serviceOnly}
                onChange={(e) => setServiceOnly(e.target.checked)}
              />
              <span>Botella exclusiva para servicios</span>
            </label>
          )}

          <div className="form-row-2">
            {editingItem && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  onDeleteStockItem(editingItem.id);
                  setFormOpen(false);
                }}
              >
                <IconTrash size={16} />
                <span>Eliminar</span>
              </button>
            )}
            <button
              type="submit"
              className="btn btn-primary"
              style={{ gridColumn: editingItem ? undefined : '1 / -1' }}
            >
              <IconCheck size={17} />
              <span>Guardar</span>
            </button>
          </div>
        </form>
      </BottomSheet>

      {/* Merma / Consumo Interno Sheet with Active Product & StockItem Search */}
      <BottomSheet
        open={logMode !== null}
        title={logMode === 'waste' ? 'Registrar merma / dañado' : 'Consumo interno / cortesía'}
        onClose={() => setLogMode(null)}
        id="stock-event-sheet"
        variant="drawer"
      >
        <form className="form-stack" onSubmit={handleSubmitLog}>
          <div className="field-group">
            <label className="field-label" htmlFor="log-item-search">
              Buscar producto o insumo
            </label>
            <div style={{ position: 'relative' }}>
              <span
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                  pointerEvents: 'none',
                  display: 'inline-flex',
                }}
              >
                <IconSearch size={16} />
              </span>
              <input
                id="log-item-search"
                type="search"
                className="field-input"
                style={{ paddingLeft: 36, paddingRight: logTargetProductId || logTargetStockId ? 38 : undefined }}
                value={logSearchQuery}
                onChange={(e) => {
                  setLogSearchQuery(e.target.value);
                  setLogTargetName(e.target.value);
                  if (logTargetProductId || logTargetStockId) {
                    setLogTargetProductId(undefined);
                    setLogTargetStockId(undefined);
                    setLogTargetCurrentStock(null);
                    setLogTargetIsToggle(false);
                  }
                }}
                placeholder="Ej. Polar Pilsen, Carne, Pollo crispy, Pan…"
                autoComplete="off"
                required
              />
              {(logTargetProductId || logTargetStockId) && (
                <button
                  type="button"
                  onClick={clearLogSelection}
                  aria-label="Cambiar selección"
                  style={{
                    position: 'absolute',
                    right: 6,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    width: 30,
                    height: 30,
                    color: 'var(--text-muted)',
                    fontSize: '1.15rem',
                  }}
                >
                  ×
                </button>
              )}
            </div>

            {filteredLogMatches.length > 0 && (
              <div
                id="log-item-results"
                className="card-elevated form-stack"
                style={{ gap: 4, maxHeight: 190, overflowY: 'auto', padding: 6 }}
              >
                {filteredLogMatches.map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    id={`log-pick-${entry.id}`}
                    className="btn btn-xs btn-secondary"
                    style={{ justifyContent: 'space-between', textAlign: 'left', minHeight: 36 }}
                    onClick={() => selectLogEntry(entry)}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {entry.nombre}
                    </span>
                    <span className="status-pill neutral tabular" style={{ fontSize: '0.69rem' }}>
                      {entry.meta}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {logTargetProductId || logTargetStockId ? (
              <div
                className="status-pill ok tabular"
                id="log-deduction-preview"
                style={{ alignSelf: 'flex-start', marginTop: 4 }}
              >
                {logTargetIsToggle
                  ? `Vinculado a ${logTargetName} (control Hay / No hay)`
                  : `Descontará ${parsedLogQty} ${logTargetUnit} de ${logTargetName} (${logTargetCurrentStock ?? 0} → ${Math.max(0, round2((logTargetCurrentStock ?? 0) - parsedLogQty))})`}
              </div>
            ) : logSearchQuery.trim() ? (
              <span style={{ fontSize: '0.75rem', color: 'var(--warning-text)', marginTop: 2 }}>
                Sin vínculo seleccionado: se guardará en el registro pero no descontará stock.
              </span>
            ) : null}
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="log-qty-input">
              Cantidad
            </label>
            <input
              id="log-qty-input"
              type="text"
              inputMode={logTargetStockId ? 'decimal' : 'numeric'}
              className="field-input tabular"
              value={logQty}
              onChange={(e) => setLogQty(e.target.value)}
            />
          </div>

          {logMode === 'waste' ? (
            <div className="field-group">
              <span className="field-label">Motivo</span>
              <div className="payment-wrap-chips">
                {WASTE_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`filter-chip ${logReason === r ? 'active' : ''}`}
                    onClick={() => setLogReason(r)}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="field-group">
              <span className="field-label">Tipo</span>
              <div className="segmented cols-3">
                {(
                  [
                    ['jefe', 'Consumo Jefe'],
                    ['personal', 'Personal'],
                    ['cortesia', 'Cortesía'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`segmented-btn ${logCategory === key ? 'active' : ''}`}
                    onClick={() => setLogCategory(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="field-group">
            <label className="field-label" htmlFor="log-note-input">
              Nota (opcional)
            </label>
            <input
              id="log-note-input"
              type="text"
              className="field-input"
              value={logNote}
              onChange={(e) => setLogNote(e.target.value)}
              placeholder="Detalle breve…"
              maxLength={90}
            />
          </div>

          <button type="submit" id="btn-submit-stock-log" className="btn btn-lg btn-primary btn-block">
            <IconCheck size={18} />
            <span>{logMode === 'waste' ? 'Registrar merma' : 'Registrar consumo'}</span>
          </button>
        </form>
      </BottomSheet>
    </div>
  );
}
