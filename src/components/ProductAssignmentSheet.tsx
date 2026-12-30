import { useMemo, useState } from 'react';
import { BottomSheet } from './BottomSheet';
import { IconCheck, IconPlus } from './Icons';
import { getStockTrackingMode } from '../data/inventory.ts';
import type {
  Product,
  ProductOptionGroup,
  StockArea,
  StockItem,
  StockTrackingMode,
} from '../types.ts';
import { normalizeText, parseDecimalInput, round2 } from '../utils/format.ts';

interface ProductAssignmentSheetProps {
  product: Product | null;
  stockItems: StockItem[];
  canManageKitchenStock: boolean;
  canManageBarStock: boolean;
  canManageEmpaques: boolean;
  onClose: () => void;
  onSaveStockItem: (item: StockItem) => void;
  onOpenOptionsEditor?: (product: Product) => void;
  onUpdateProductOptions?: (productId: string, optionGroups: ProductOptionGroup[]) => void;
}

const AREA_LABELS: Record<StockArea, string> = {
  cocina: 'Cocina',
  botellas: 'Barra',
  empaques: 'Empaques',
};

export function ProductAssignmentSheet({
  product,
  stockItems,
  canManageKitchenStock,
  canManageBarStock,
  canManageEmpaques,
  onClose,
  onSaveStockItem,
  onOpenOptionsEditor,
}: ProductAssignmentSheetProps) {
  return (
    <BottomSheet
      open={Boolean(product)}
      title={product ? `Asignación · ${product.nombre}` : 'Asignar insumos'}
      onClose={onClose}
      id="product-assignment-sheet"
      variant="drawer"
    >
      {product && (
        <ProductAssignmentBody
          key={product.id}
          product={product}
          stockItems={stockItems}
          canManageKitchenStock={canManageKitchenStock}
          canManageBarStock={canManageBarStock}
          canManageEmpaques={canManageEmpaques}
          onClose={onClose}
          onSaveStockItem={onSaveStockItem}
          onOpenOptionsEditor={onOpenOptionsEditor}
        />
      )}
    </BottomSheet>
  );
}

function ProductAssignmentBody({
  product,
  stockItems,
  canManageKitchenStock,
  canManageBarStock,
  canManageEmpaques,
  onClose,
  onSaveStockItem,
  onOpenOptionsEditor,
}: {
  product: Product;
  stockItems: StockItem[];
  canManageKitchenStock: boolean;
  canManageBarStock: boolean;
  canManageEmpaques: boolean;
  onClose: () => void;
  onSaveStockItem: (item: StockItem) => void;
  onOpenOptionsEditor?: (product: Product) => void;
}) {
  const [search, setSearch] = useState('');
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newArea, setNewArea] = useState<StockArea>(
    product.station === 'cocina'
      ? canManageKitchenStock
        ? 'cocina'
        : canManageBarStock
          ? 'botellas'
          : 'empaques'
      : canManageBarStock
        ? 'botellas'
        : canManageKitchenStock
          ? 'cocina'
          : 'empaques',
  );
  const [newMode, setNewMode] = useState<StockTrackingMode>(
    product.station === 'cocina' ? 'counted' : 'toggle',
  );
  const [newQtyPerUse, setNewQtyPerUse] = useState('1');
  const [newStock, setNewStock] = useState('20');
  const [newUnit, setNewUnit] = useState(product.station === 'cocina' ? 'porciones' : 'uds');

  const allowedAreas = useMemo<StockArea[]>(() => {
    const list: StockArea[] = [];
    if (canManageKitchenStock) list.push('cocina');
    if (canManageBarStock) list.push('botellas');
    if (canManageEmpaques) list.push('empaques');
    return list;
  }, [canManageKitchenStock, canManageBarStock, canManageEmpaques]);

  const canEditArea = (area: StockArea) => allowedAreas.includes(area);

  const linkedItems = useMemo(
    () =>
      stockItems
        .map((item) => {
          const link = (item.linkedProducts ?? []).find((l) => l.productId === product.id);
          return link ? { item, qty: link.qty } : null;
        })
        .filter((entry): entry is { item: StockItem; qty: number } => Boolean(entry))
        .sort((a, b) => a.item.nombre.localeCompare(b.item.nombre, 'es')),
    [stockItems, product.id],
  );

  const availableToLink = useMemo(() => {
    const linkedIds = new Set(linkedItems.map((l) => l.item.id));
    const q = normalizeText(search);
    return stockItems
      .filter((item) => {
        if (linkedIds.has(item.id)) return false;
        if (!allowedAreas.includes(item.area)) return false;
        if (!q) return true;
        return (
          normalizeText(item.nombre).includes(q) ||
          normalizeText(AREA_LABELS[item.area]).includes(q)
        );
      })
      .sort((a, b) => {
        const aPref =
          (product.station === 'cocina' && a.area === 'cocina') ||
          (product.station !== 'cocina' && a.area === 'botellas')
            ? 0
            : 1;
        const bPref =
          (product.station === 'cocina' && b.area === 'cocina') ||
          (product.station !== 'cocina' && b.area === 'botellas')
            ? 0
            : 1;
        if (aPref !== bPref) return aPref - bPref;
        return a.nombre.localeCompare(b.nombre, 'es');
      });
  }, [stockItems, linkedItems, search, product.station, allowedAreas]);

  const handleLinkStockItem = (item: StockItem, qty = 1) => {
    const mode = getStockTrackingMode(item);
    const safeQty = mode === 'toggle' ? 1 : Math.max(0.01, round2(qty));
    const prevLinks = item.linkedProducts ?? [];
    const exists = prevLinks.some((l) => l.productId === product.id);
    const nextLinks = exists
      ? prevLinks.map((l) => (l.productId === product.id ? { ...l, qty: safeQty } : l))
      : [...prevLinks, { productId: product.id, qty: safeQty }];
    onSaveStockItem({
      ...item,
      linkedProducts: nextLinks,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleUnlinkStockItem = (item: StockItem) => {
    const nextLinks = (item.linkedProducts ?? []).filter((l) => l.productId !== product.id);
    onSaveStockItem({
      ...item,
      linkedProducts: nextLinks.length > 0 ? nextLinks : undefined,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCreateAndLink = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName) return;
    const perUse =
      newMode === 'toggle'
        ? 1
        : Math.max(0.01, round2(parseDecimalInput(newQtyPerUse) || 1));
    const initialStock =
      newMode === 'toggle' ? 1 : Math.max(0, round2(parseDecimalInput(newStock) || 0));
    const created: StockItem = {
      id: `stk_${newArea}_${Date.now().toString(36)}`,
      area: newArea,
      nombre: cleanName,
      unidad: newUnit.trim() || 'uds',
      stock: initialStock,
      stockMinimo: newMode === 'toggle' ? 1 : Math.min(5, Math.max(1, Math.floor(initialStock / 4) || 1)),
      available: newMode === 'toggle' ? true : initialStock > 0,
      trackingMode: newMode,
      linkedProducts: [{ productId: product.id, qty: perUse }],
      updatedAt: new Date().toISOString(),
    };
    onSaveStockItem(created);
    setNewName('');
    setNewQtyPerUse('1');
    setCreating(false);
  };

  const optionCount = product.optionGroups?.length ?? 0;

  return (
    <div className="form-stack">
      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
        Configura qué insumos se descuentan siempre al vender <strong>{product.nombre}</strong> (o
        qué insumos lo apagan en cascada si están en OFF).
      </p>

      {/* Section A: Fixed Linked Stock Items */}
      <section className="card-elevated form-stack" style={{ gap: 8 }}>
        <span className="field-label" style={{ marginBottom: 0 }}>
          Insumos fijos de este producto ({linkedItems.length})
        </span>

        {linkedItems.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Sin insumos fijos vinculados. Agrega abajo (ej. Tenders −1, Papas −1 o Limón ON/OFF).
          </p>
        ) : (
          <div className="form-stack" style={{ gap: 6 }}>
            {linkedItems.map(({ item, qty }) => {
              const isToggle = getStockTrackingMode(item) === 'toggle';
              const editable = canEditArea(item.area);
              const draftVal = qtyDrafts[item.id] ?? String(qty);
              return (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{item.nombre}</div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                      {AREA_LABELS[item.area]} ·{' '}
                      {isToggle ? (item.available ? 'Hay (ON/OFF)' : 'OFF (bloquea)') : `Stock: ${item.stock} ${item.unidad}`}
                    </div>
                  </div>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    {!isToggle && editable && (
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.76rem' }}>
                        <span>−</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="field-input tabular"
                          style={{ width: 58, minHeight: 34, padding: '0 6px', textAlign: 'center' }}
                          value={draftVal}
                          onChange={(e) =>
                            setQtyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          onBlur={() => {
                            const parsed = parseDecimalInput(draftVal);
                            if (Number.isFinite(parsed) && parsed > 0 && round2(parsed) !== qty) {
                              handleLinkStockItem(item, parsed);
                            }
                            setQtyDrafts((prev) => {
                              const next = { ...prev };
                              delete next[item.id];
                              return next;
                            });
                          }}
                          aria-label={`Descuento de ${item.nombre} por venta`}
                        />
                      </label>
                    )}
                    {isToggle && <span className="status-pill neutral">ON/OFF</span>}
                    {editable && (
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost"
                        style={{ color: 'var(--danger-text)' }}
                        onClick={() => handleUnlinkStockItem(item)}
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Search & Add Existing Stock Item */}
      {allowedAreas.length > 0 && (
        <section className="form-stack" style={{ gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span className="field-label" style={{ marginBottom: 0 }}>
              Agregar insumo existente
            </span>
            <button
              type="button"
              className="btn btn-xs btn-secondary"
              onClick={() => setCreating((v) => !v)}
            >
              <IconPlus size={13} />
              <span>{creating ? 'Cerrar' : 'Crear nuevo insumo'}</span>
            </button>
          </div>

          {creating && (
            <form className="card-elevated form-stack" style={{ gap: 8 }} onSubmit={handleCreateAndLink}>
              <input
                type="text"
                className="field-input"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ej. Tenders, Salsa BBQ, Limón, Parchita…"
                required
              />
              <div className="segmented">
                <button
                  type="button"
                  className={`segmented-btn ${newMode === 'counted' ? 'active' : ''}`}
                  onClick={() => setNewMode('counted')}
                >
                  Contado (descuenta)
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${newMode === 'toggle' ? 'active' : ''}`}
                  onClick={() => setNewMode('toggle')}
                >
                  Hay / No hay
                </button>
              </div>
              <div className="form-row-2">
                <select
                  className="field-select"
                  value={newArea}
                  onChange={(e) => setNewArea(e.target.value as StockArea)}
                >
                  {allowedAreas.map((a) => (
                    <option key={a} value={a}>
                      {AREA_LABELS[a]}
                    </option>
                  ))}
                </select>
                {newMode === 'counted' && (
                  <input
                    type="text"
                    inputMode="decimal"
                    className="field-input tabular"
                    value={newQtyPerUse}
                    onChange={(e) => setNewQtyPerUse(e.target.value)}
                    placeholder="Descuenta por uso (ej. 1)"
                    aria-label="Descuento por uso"
                  />
                )}
              </div>
              {newMode === 'counted' && (
                <div className="form-row-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    className="field-input tabular"
                    value={newStock}
                    onChange={(e) => setNewStock(e.target.value)}
                    placeholder="Stock inicial"
                  />
                  <input
                    type="text"
                    className="field-input"
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    placeholder="Unidad (uds, porciones)"
                  />
                </div>
              )}
              <button type="submit" className="btn btn-sm btn-primary btn-block">
                <IconCheck size={15} />
                <span>Crear y vincular</span>
              </button>
            </form>
          )}

          <input
            type="search"
            id="assign-stock-search"
            className="field-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar insumo de cocina, barra o empaques…"
          />

          <div
            className="form-stack"
            style={{ gap: 5, maxHeight: 220, overflowY: 'auto', paddingRight: 2 }}
          >
            {availableToLink.slice(0, 14).map((item) => {
              const isToggle = getStockTrackingMode(item) === 'toggle';
              return (
                <button
                  key={item.id}
                  type="button"
                  className="btn btn-sm btn-secondary"
                  style={{ justifyContent: 'space-between', textAlign: 'left' }}
                  onClick={() => handleLinkStockItem(item, 1)}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    + {item.nombre}
                  </span>
                  <span className="status-pill neutral tabular" style={{ fontSize: '0.7rem' }}>
                    {AREA_LABELS[item.area]} · {isToggle ? 'ON/OFF' : `${item.stock} ${item.unidad}`}
                  </span>
                </button>
              );
            })}
            {availableToLink.length === 0 && (
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                No hay más insumos disponibles con esa búsqueda.
              </span>
            )}
          </div>
        </section>
      )}

      {/* Section B: Option Groups (Doble Play, Triple Play, Tequeños mixtos, Pan) */}
      {onOpenOptionsEditor && (
        <section className="card-elevated form-stack" style={{ gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div>
              <strong style={{ fontSize: '0.88rem' }}>
                Opciones variables ({optionCount})
              </strong>
              <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                Para combos variables como Doble Play (1 carne + 1 pollo crispy), pan o sabores de
                tequeños, cada opción descuenta su propio insumo.
              </p>
            </div>
          </div>
          <button
            type="button"
            id="btn-assignment-open-options"
            className="btn btn-sm btn-primary btn-block"
            onClick={() => {
              onClose();
              onOpenOptionsEditor(product);
            }}
          >
            Configurar opciones y descuentos por opción
          </button>
        </section>
      )}
    </div>
  );
}
