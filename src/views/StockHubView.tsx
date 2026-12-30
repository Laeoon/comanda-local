import { useMemo, useState } from 'react';
import { BottomSheet } from '../components/BottomSheet';
import { IconAlert, IconCheck, IconPlus, IconTrash } from '../components/Icons';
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
  const [editingItem, setEditingItem] = useState<StockItem | null>(null);
  const [nombre, setNombre] = useState('');
  const [unidad, setUnidad] = useState('uds');
  const [stockRaw, setStockRaw] = useState('0');
  const [minRaw, setMinRaw] = useState('3');
  const [trackingMode, setTrackingMode] = useState<StockTrackingMode>('counted');
  const [linkedProducts, setLinkedProducts] = useState<StockProductLink[]>([]);
  const [linkProductId, setLinkProductId] = useState('');
  const [linkQtyRaw, setLinkQtyRaw] = useState('1');
  const [serviceOnly, setServiceOnly] = useState(false);

  // Quick Waste / Internal Consumption Sheet
  const [logMode, setLogMode] = useState<'waste' | 'internal' | null>(null);
  const [logTargetName, setLogTargetName] = useState('');
  const [logTargetStockId, setLogTargetStockId] = useState<string | undefined>(undefined);
  const [logTargetProductId, setLogTargetProductId] = useState<string | undefined>(undefined);
  const [logTargetArea, setLogTargetArea] = useState<'barra' | 'cocina' | 'empaques'>('barra');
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

  const sortedProductsForLinking = useMemo(
    () => [...products].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    [products],
  );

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

  const openCreateStock = () => {
    setEditingItem(null);
    setNombre('');
    setUnidad(activeTab === 'botellas' ? 'botellas' : activeTab === 'cocina' ? 'porciones' : 'uds');
    setStockRaw('0');
    setMinRaw(activeTab === 'botellas' ? '1' : '5');
    setTrackingMode(activeTab === 'botellas' ? 'toggle' : 'counted');
    setLinkedProducts([]);
    setLinkProductId(sortedProductsForLinking[0]?.id ?? '');
    setLinkQtyRaw('1');
    setServiceOnly(false);
    setFormOpen(true);
  };

  const openEditStock = (item: StockItem) => {
    setEditingItem(item);
    setNombre(item.nombre);
    setUnidad(item.unidad);
    setStockRaw(String(item.stock));
    setMinRaw(String(item.stockMinimo));
    setTrackingMode(getStockTrackingMode(item));
    setLinkedProducts(item.linkedProducts ? [...item.linkedProducts] : []);
    setLinkProductId(sortedProductsForLinking[0]?.id ?? '');
    setLinkQtyRaw('1');
    setServiceOnly(Boolean(item.serviceOnly));
    setFormOpen(true);
  };

  const handleAddLink = () => {
    if (!linkProductId) return;
    const parsedQty = parseDecimalInput(linkQtyRaw);
    const safeQty =
      trackingMode === 'toggle'
        ? 1
        : Number.isFinite(parsedQty) && parsedQty > 0
          ? round2(parsedQty)
          : 1;
    setLinkedProducts((prev) => {
      const idx = prev.findIndex((l) => l.productId === linkProductId);
      if (idx >= 0) {
        return prev.map((l, i) => (i === idx ? { ...l, qty: safeQty } : l));
      }
      return [...prev, { productId: linkProductId, qty: safeQty }];
    });
    setLinkQtyRaw('1');
  };

  const handleSaveStockForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nombre.trim();
    if (!cleanName || activeTab === 'menu') return;
    const parsedStock = Math.max(0, round2(parseDecimalInput(stockRaw) || 0));
    const parsedMin = Math.max(0, round2(parseDecimalInput(minRaw) || 0));
    const area: StockArea = activeTab;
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

  const openWasteForStock = (item: StockItem) => {
    setLogTargetName(item.nombre);
    setLogTargetStockId(item.id);
    setLogTargetProductId(undefined);
    setLogTargetArea(item.area === 'botellas' ? 'barra' : item.area);
    setLogQty('1');
    setLogReason(item.area === 'cocina' ? 'Quemado en cocina' : 'Botella partida');
    setLogNote('');
    setLogMode('waste');
  };

  const openInternalForStock = (item: StockItem) => {
    setLogTargetName(item.nombre);
    setLogTargetStockId(item.id);
    setLogTargetProductId(undefined);
    setLogTargetArea(item.area === 'botellas' ? 'barra' : item.area);
    setLogQty('1');
    setLogCategory('jefe');
    setLogNote('');
    setLogMode('internal');
  };

  const handleSubmitLog = (e: React.FormEvent) => {
    e.preventDefault();
    const q = Math.max(1, Math.floor(Number.parseInt(logQty, 10) || 1));
    if (!logTargetName.trim()) return;
    if (logMode === 'waste') {
      onLogWaste({
        area: logTargetArea,
        itemName: logTargetName.trim(),
        quantity: q,
        unit: 'uds',
        reason: logReason,
        note: logNote.trim() || undefined,
        stockItemId: logTargetStockId,
        productId: logTargetProductId,
      });
    } else if (logMode === 'internal') {
      onLogInternalConsumption({
        category: logCategory,
        itemName: logTargetName.trim(),
        quantity: q,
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
    botellas: 'Barra / Botellas',
    empaques: 'Empaques',
  };

  return (
    <div className="view-section">
      {/* Role-scoped Stock Sub-Navigation */}
      <div className="chips-scroll" role="tablist" aria-label="Áreas de inventario">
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
              className={`filter-chip tabular ${activeTab === tab ? 'active' : ''}`}
              onClick={() => setSelectedTab(tab)}
            >
              {tabLabels[tab]} ({count})
            </button>
          );
        })}
        <button
          type="button"
          id="btn-quick-waste-log"
          className="filter-chip"
          onClick={() => {
            setLogTargetName('');
            setLogTargetStockId(undefined);
            setLogTargetProductId(undefined);
            setLogTargetArea(
              activeTab === 'cocina' ? 'cocina' : activeTab === 'empaques' ? 'empaques' : 'barra',
            );
            setLogQty('1');
            setLogNote('');
            setLogMode('waste');
          }}
        >
          + Merma / Dañado
        </button>
        <button
          type="button"
          id="btn-quick-internal-log"
          className="filter-chip"
          onClick={() => {
            setLogTargetName('');
            setLogTargetStockId(undefined);
            setLogTargetProductId(undefined);
            setLogTargetArea('barra');
            setLogQty('1');
            setLogCategory('jefe');
            setLogNote('');
            setLogMode('internal');
          }}
        >
          + Consumo interno
        </button>
      </div>

      {/* Menu Products Tab (with 1-tap ON/OFF availability switch) */}
      {activeTab === 'menu' && (
        <InventarioView
          products={roleProducts}
          stockItems={stockItems}
          bcvRate={bcvRate}
          canEditCatalog={permissions.isAdmin}
          canEditOptions={permissions.canManageKitchenStock || permissions.canManageBarStock}
          onAddProduct={onAddProduct}
          onUpdateProduct={onUpdateProduct}
          onUpdateProductOptions={onUpdateProductOptions}
          onDeleteProduct={onDeleteProduct}
          onAdjustStock={onAdjustStock}
          onSetStock={onSetStock}
          onToggleAvailable={onToggleProductAvailable}
          onReportWaste={(prod) => {
            setLogTargetName(prod.nombre);
            setLogTargetProductId(prod.id);
            setLogTargetStockId(undefined);
            setLogTargetArea(prod.station === 'cocina' ? 'cocina' : 'barra');
            setLogQty('1');
            setLogReason(prod.station === 'cocina' ? 'Quemado en cocina' : 'Congelada / mala');
            setLogNote('');
            setLogMode('waste');
          }}
          onReportInternal={(prod) => {
            setLogTargetName(prod.nombre);
            setLogTargetProductId(prod.id);
            setLogTargetStockId(undefined);
            setLogTargetArea(prod.station === 'cocina' ? 'cocina' : 'barra');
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
                  ? 'Vincula carnes, pollo, pan o tequeños para descontar al enviar la ronda.'
                  : activeTab === 'botellas'
                    ? 'Usa "Hay / No hay" (limón, parchita, botellas) para apagar productos en cascada.'
                    : 'Bolsas, porta hamburguesas y servilletas vinculables a platos.'}
              </p>
            </div>
            <button
              type="button"
              id="btn-add-stock-item"
              className="btn btn-sm btn-primary"
              onClick={openCreateStock}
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
                onClick={openCreateStock}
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
                const isLow = !isToggle && item.available && item.stock > 0 && item.stock <= item.stockMinimo;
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

      {/* Create/Edit DIY Stock Item Sheet */}
      <BottomSheet
        open={formOpen}
        title={editingItem ? 'Editar insumo' : 'Nuevo insumo'}
        onClose={() => setFormOpen(false)}
        id="stock-item-form-sheet"
      >
        <form className="form-stack" onSubmit={handleSaveStockForm}>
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
                activeTab === 'cocina'
                  ? 'Ej. Carne 150g, Pollo, Pan brioche, Tequeño queso…'
                  : activeTab === 'botellas'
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

          {/* DIY Product Linker */}
          <div className="card-elevated form-stack" style={{ gap: 8 }}>
            <span className="field-label" style={{ marginBottom: 0 }}>
              {trackingMode === 'toggle'
                ? 'Productos que se apagan si pones OFF'
                : 'Se descuenta al vender (DIY)'}
            </span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <select
                id="stock-link-product"
                className="field-input"
                style={{ flex: 2, minWidth: 150 }}
                value={linkProductId}
                onChange={(e) => setLinkProductId(e.target.value)}
                aria-label="Seleccionar producto del menú"
              >
                {sortedProductsForLinking.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </select>
              {trackingMode === 'counted' && (
                <input
                  id="stock-link-qty"
                  type="text"
                  inputMode="decimal"
                  className="field-input tabular"
                  style={{ width: 70 }}
                  value={linkQtyRaw}
                  onChange={(e) => setLinkQtyRaw(e.target.value)}
                  aria-label="Cantidad descontada por venta"
                  placeholder="1"
                />
              )}
              <button
                type="button"
                id="btn-add-stock-link"
                className="btn btn-sm btn-secondary"
                onClick={handleAddLink}
              >
                Vincular
              </button>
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
          </div>

          {activeTab === 'botellas' && (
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

      {/* Merma / Consumo Interno Sheet */}
      <BottomSheet
        open={logMode !== null}
        title={logMode === 'waste' ? 'Registrar merma / dañado' : 'Consumo interno / cortesía'}
        onClose={() => setLogMode(null)}
        id="stock-event-sheet"
      >
        <form className="form-stack" onSubmit={handleSubmitLog}>
          <div className="field-group">
            <label className="field-label" htmlFor="log-item-name">
              Producto o insumo
            </label>
            <input
              id="log-item-name"
              type="text"
              className="field-input"
              value={logTargetName}
              onChange={(e) => setLogTargetName(e.target.value)}
              placeholder="Ej. Polar Pilsen, Carne de res, Pan…"
              required
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="log-qty-input">
              Cantidad
            </label>
            <input
              id="log-qty-input"
              type="number"
              min={1}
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
