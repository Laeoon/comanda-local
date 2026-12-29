import { useMemo, useState } from 'react';
import { BottomSheet } from '../components/BottomSheet';
import { IconAlert, IconCheck, IconPlus, IconTrash } from '../components/Icons';
import type {
  EffectivePermissions,
  InternalConsumptionCategory,
  Product,
  StockArea,
  StockItem,
} from '../types.ts';
import { InventarioView } from './InventarioView';

interface StockHubViewProps {
  permissions: EffectivePermissions;
  products: Product[];
  stockItems: StockItem[];
  bcvRate: number;
  onAddProduct: (data: Omit<Product, 'id' | 'usageCount'>) => void;
  onUpdateProduct: (id: string, data: Omit<Product, 'id' | 'usageCount'>) => void;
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

  // Manual Stock Item Form Sheet
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<StockItem | null>(null);
  const [nombre, setNombre] = useState('');
  const [unidad, setUnidad] = useState('uds');
  const [stockRaw, setStockRaw] = useState('0');
  const [minRaw, setMinRaw] = useState('3');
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

  const areaItems = useMemo(() => {
    if (activeTab === 'menu') return [];
    return stockItems
      .filter((item) => item.area === activeTab)
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [stockItems, activeTab]);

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

  const openCreateStock = () => {
    setEditingItem(null);
    setNombre('');
    setUnidad(activeTab === 'botellas' ? 'botellas' : activeTab === 'cocina' ? 'porciones' : 'uds');
    setStockRaw('0');
    setMinRaw(activeTab === 'botellas' ? '1' : '5');
    setServiceOnly(false);
    setFormOpen(true);
  };

  const openEditStock = (item: StockItem) => {
    setEditingItem(item);
    setNombre(item.nombre);
    setUnidad(item.unidad);
    setStockRaw(String(item.stock));
    setMinRaw(String(item.stockMinimo));
    setServiceOnly(Boolean(item.serviceOnly));
    setFormOpen(true);
  };

  const handleSaveStockForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nombre.trim();
    if (!cleanName || activeTab === 'menu') return;
    const parsedStock = Math.max(0, Math.floor(Number.parseInt(stockRaw, 10) || 0));
    const parsedMin = Math.max(0, Math.floor(Number.parseInt(minRaw, 10) || 0));
    const area: StockArea = activeTab;
    onSaveStockItem({
      id: editingItem?.id ?? `stk_${area}_${Date.now().toString(36)}`,
      area,
      nombre: cleanName,
      unidad: unidad.trim() || 'uds',
      stock: parsedStock,
      stockMinimo: parsedMin,
      available: editingItem ? editingItem.available : parsedStock > 0,
      serviceOnly: area === 'botellas' ? serviceOnly : undefined,
      updatedAt: new Date().toISOString(),
    });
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
    botellas: 'Botellas',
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
            setLogTargetArea(activeTab === 'cocina' ? 'cocina' : activeTab === 'empaques' ? 'empaques' : 'barra');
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
          bcvRate={bcvRate}
          canEditCatalog={permissions.isAdmin}
          onAddProduct={onAddProduct}
          onUpdateProduct={onUpdateProduct}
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

      {/* Manual Role Stock Tabs: Cocina / Botellas / Empaques */}
      {activeTab !== 'menu' && (
        <>
          <div className="section-header">
            <div>
              <h2 className="section-title">
                {activeTab === 'cocina'
                  ? 'Stock de Cocina'
                  : activeTab === 'botellas'
                    ? 'Botellas de Barra'
                    : 'Empaques y Papelería'}
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {activeTab === 'cocina'
                  ? 'Carne, pollo, pan, queso y materia prima de cocina.'
                  : activeTab === 'botellas'
                    ? 'Botellas enteras y disponibilidad Hay / Agotado.'
                    : 'Bolsas para llevar, porta hamburguesa, porta papas, servilletas.'}
              </p>
            </div>
            <button
              type="button"
              id="btn-add-stock-item"
              className="btn btn-sm btn-primary"
              onClick={openCreateStock}
            >
              <IconPlus size={16} />
              <span>Nuevo</span>
            </button>
          </div>

          {areaItems.length === 0 ? (
            <div className="empty-state">
              <h3 className="empty-state-title">Sin ítems creados aún</h3>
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
                      ? 'Agregar botella'
                      : 'Agregar empaque'}
                </span>
              </button>
            </div>
          ) : (
            <div className="inventory-grid">
              {areaItems.map((item) => {
                const isOut = item.stock === 0 || !item.available;
                const isLow = item.stock > 0 && item.stock <= item.stockMinimo;
                return (
                  <article
                    key={item.id}
                    className={`inv-card ${isOut ? 'is-out' : isLow ? 'is-low' : ''}`}
                  >
                    <div className="inv-card-top">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.96rem' }}>{item.nombre}</strong>
                          {item.serviceOnly && (
                            <span className="status-pill neutral">Solo servicio</span>
                          )}
                        </div>
                        <div className="tabular" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                          Stock: <strong>{item.stock}</strong> {item.unidad} · Mín: {item.stockMinimo}
                        </div>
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
                      <div className="stock-joined-stepper" role="group" aria-label={`Ajustar cantidad de ${item.nombre}`}>
                        <button
                          type="button"
                          className="stock-stepper-btn tabular"
                          onClick={() =>
                            onSaveStockItem({
                              ...item,
                              stock: Math.max(0, item.stock - 1),
                              available: item.stock - 1 > 0 ? item.available : false,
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
                              stock: item.stock + 1,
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
                            stock: item.stock + 5,
                            available: true,
                            updatedAt: new Date().toISOString(),
                          })
                        }
                      >
                        +5
                      </button>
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

      {/* Create/Edit Manual Stock Item Sheet */}
      <BottomSheet
        open={formOpen}
        title={editingItem ? 'Editar ítem' : 'Nuevo ítem de stock'}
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
                  ? 'Ej. Carne de res, Pan brioche, Pollo…'
                  : activeTab === 'botellas'
                    ? 'Ej. Ron Carta Roja, Gran Reserva, Whisky 12…'
                    : 'Ej. Bolsa para llevar, Porta papas…'
              }
              required
            />
          </div>

          <div className="form-row-2">
            <div className="field-group">
              <label className="field-label" htmlFor="stock-qty-input">
                Cantidad actual
              </label>
              <input
                id="stock-qty-input"
                type="number"
                min={0}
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
                type="number"
                min={0}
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
              placeholder="uds, porciones, botellas, paquetes…"
            />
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
            <button type="submit" className="btn btn-primary" style={{ gridColumn: editingItem ? undefined : '1 / -1' }}>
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
