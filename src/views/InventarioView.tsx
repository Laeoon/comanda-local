import { useEffect, useMemo, useRef, useState } from 'react';
import { BottomSheet } from '../components/BottomSheet';
import { IconEdit, IconPlus, IconTrash } from '../components/Icons';
import { ProductAssignmentSheet } from '../components/ProductAssignmentSheet';
import { ProductOptionsEditorSheet } from '../components/ProductOptionsEditorSheet';
import { SearchInput } from '../components/SearchInput';
import { getStockTrackingMode } from '../data/inventory.ts';
import { sortCategoriesByMenuOrder } from '../data/menuCatalog.ts';
import type { Product, ProductOptionGroup, StockItem } from '../types';
import { DEFAULT_CATEGORIES } from '../types';
import {
  formatBs,
  formatUsd,
  normalizeText,
  parseDecimalInput,
  round2,
  usdToBs,
} from '../utils/format';

interface InventarioViewProps {
  products: Product[];
  stockItems?: StockItem[];
  bcvRate: number;
  canEditCatalog?: boolean;
  canEditOptions?: boolean;
  canManageKitchenStock?: boolean;
  canManageBarStock?: boolean;
  canManageEmpaques?: boolean;
  onAddProduct: (data: Omit<Product, 'id' | 'usageCount'>) => void;
  onUpdateProduct: (id: string, data: Omit<Product, 'id' | 'usageCount'>) => void;
  onUpdateProductOptions?: (productId: string, optionGroups: ProductOptionGroup[]) => void;
  onSaveStockItem?: (item: StockItem) => void;
  onOpenMenuCurator?: () => void;
  onDeleteProduct: (id: string) => void;
  onAdjustStock: (id: string, delta: number) => void;
  onSetStock: (id: string, stock: number) => void;
  onToggleAvailable?: (id: string) => void;
  onReportWaste?: (product: Product) => void;
  onReportInternal?: (product: Product) => void;
}

export function InventarioView({
  products,
  stockItems = [],
  bcvRate,
  canEditCatalog = true,
  canEditOptions = false,
  canManageKitchenStock = false,
  canManageBarStock = false,
  canManageEmpaques = false,
  onAddProduct,
  onUpdateProduct,
  onUpdateProductOptions,
  onSaveStockItem,
  onOpenMenuCurator,
  onDeleteProduct,
  onAdjustStock,
  onSetStock,
  onToggleAvailable,
  onReportWaste,
  onReportInternal,
}: InventarioViewProps) {
  const [query, setQuery] = useState('');
  const [filterKey, setFilterKey] = useState<string>('__all__');

  // Product modal form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');
  const [categoria, setCategoria] = useState<string>('Cervezas');
  const [customCategory, setCustomCategory] = useState('');
  const [precioRaw, setPrecioRaw] = useState('');
  const [stockRaw, setStockRaw] = useState('0');
  const [minStockRaw, setMinStockRaw] = useState('5');
  const [descriptionRaw, setDescriptionRaw] = useState('');
  const [showInPublicMenu, setShowInPublicMenu] = useState(true);
  const [sortOrderRaw, setSortOrderRaw] = useState('');
  const [isTobo, setIsTobo] = useState(false);
  const [toboUnitsRaw, setToboUnitsRaw] = useState('10');
  const [toboBeerIds, setToboBeerIds] = useState<string[]>([]);
  const [formError, setFormError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [optionsProduct, setOptionsProduct] = useState<Product | null>(null);
  const [assignProduct, setAssignProduct] = useState<Product | null>(null);

  const liveBeerCandidates = useMemo(
    () =>
      products
        .filter((p) => !p.isTobo && (p.categoria === 'Cervezas' || p.isQuickBeer))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    [products],
  );

  const linkedStockByProduct = useMemo(() => {
    const map = new Map<string, Array<{ nombre: string; qty: number; isToggle: boolean; available: boolean }>>();
    for (const s of stockItems) {
      const isToggle = getStockTrackingMode(s) === 'toggle';
      for (const l of s.linkedProducts ?? []) {
        const list = map.get(l.productId) ?? [];
        list.push({ nombre: s.nombre, qty: l.qty, isToggle, available: s.available });
        map.set(l.productId, list);
      }
    }
    return map;
  }, [stockItems]);

  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});
  const stockTimersRef = useRef<Map<string, number>>(new Map());
  const stockPendingRef = useRef<Map<string, number>>(new Map());
  const onSetStockRef = useRef(onSetStock);
  useEffect(() => {
    onSetStockRef.current = onSetStock;
  }, [onSetStock]);

  const flushStockInput = (productId: string) => {
    const timer = stockTimersRef.current.get(productId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      stockTimersRef.current.delete(productId);
    }
    const pendingVal = stockPendingRef.current.get(productId);
    if (pendingVal !== undefined) {
      stockPendingRef.current.delete(productId);
      onSetStockRef.current(productId, pendingVal);
    }
  };

  useEffect(() => {
    const timers = stockTimersRef.current;
    const pendings = stockPendingRef.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
      for (const [id, val] of pendings.entries()) onSetStockRef.current(id, val);
      pendings.clear();
    };
  }, []);

  const scheduleStockSave = (productId: string, val: number) => {
    stockPendingRef.current.set(productId, val);
    const prevTimer = stockTimersRef.current.get(productId);
    if (prevTimer !== undefined) window.clearTimeout(prevTimer);
    const nextTimer = window.setTimeout(() => {
      flushStockInput(productId);
    }, 450);
    stockTimersRef.current.set(productId, nextTimer);
  };

  const stats = useMemo(() => {
    let outCount = 0;
    let lowCount = 0;
    for (const p of products) {
      if (p.stock === 0) outCount += 1;
      else if (p.stock <= p.stockMinimo) lowCount += 1;
    }
    return { total: products.length, outCount, lowCount, alertCount: outCount + lowCount };
  }, [products]);

  const categories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const p of products) {
      if (p.categoria) set.add(p.categoria);
    }
    return Array.from(set);
  }, [products]);

  const productCategories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.categoria) set.add(p.categoria);
    }
    return sortCategoriesByMenuOrder(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = normalizeText(query);
    return products
      .filter((p) => {
        if (filterKey === '__alerts__' && p.stock > p.stockMinimo) return false;
        if (
          filterKey !== '__all__' &&
          filterKey !== '__alerts__' &&
          p.categoria !== filterKey
        ) {
          return false;
        }
        if (!q) return true;
        return normalizeText(p.nombre).includes(q) || normalizeText(p.categoria).includes(q);
      })
      .sort((a, b) => {
        // Put out of stock and low stock first when viewing alerts
        if (filterKey === '__alerts__') {
          if (a.stock !== b.stock) return a.stock - b.stock;
        }
        return a.nombre.localeCompare(b.nombre, 'es');
      });
  }, [products, query, filterKey]);

  const openCreateForm = () => {
    setEditingId(null);
    setNombre('');
    setCategoria('Cervezas');
    setCustomCategory('');
    setPrecioRaw('');
    setStockRaw('10');
    setMinStockRaw('5');
    setDescriptionRaw('');
    setShowInPublicMenu(true);
    setSortOrderRaw('');
    setIsTobo(false);
    setToboUnitsRaw('10');
    setToboBeerIds([]);
    setFormError('');
    setConfirmDelete(false);
    setFormOpen(true);
  };

  const openEditForm = (product: Product) => {
    setEditingId(product.id);
    setNombre(product.nombre);
    if (categories.includes(product.categoria)) {
      setCategoria(product.categoria);
      setCustomCategory('');
    } else {
      setCategoria('__custom__');
      setCustomCategory(product.categoria);
    }
    setPrecioRaw(product.precioUsd.toFixed(2));
    setStockRaw(String(product.stock));
    setMinStockRaw(String(product.stockMinimo));
    setDescriptionRaw(product.description ?? '');
    setShowInPublicMenu(product.showInPublicMenu !== false);
    setSortOrderRaw(typeof product.sortOrder === 'number' ? String(product.sortOrder) : '');
    setIsTobo(Boolean(product.isTobo));
    setToboUnitsRaw(String(product.toboUnits ?? 10));
    setToboBeerIds(product.toboBeerIds ? [...product.toboBeerIds] : []);
    setFormError('');
    setConfirmDelete(false);
    setFormOpen(true);
  };

  const parsedPrice = parseDecimalInput(precioRaw);

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = nombre.trim();
    if (!trimmedName) {
      setFormError('Escribe el nombre del producto.');
      return;
    }
    const finalCat =
      categoria === '__custom__' ? customCategory.trim() || 'Otros' : categoria;
    const price = parseDecimalInput(precioRaw);
    if (!Number.isFinite(price) || price < 0) {
      setFormError('Ingresa un precio en USD válido (0 o mayor).');
      return;
    }
    const stock = Math.max(0, Math.floor(Number.parseInt(stockRaw || '0', 10) || 0));
    const stockMinimo = Math.max(0, Math.floor(Number.parseInt(minStockRaw || '0', 10) || 0));
    const trimmedDesc = descriptionRaw.trim().slice(0, 200);
    const parsedOrder =
      sortOrderRaw.trim() !== '' ? Number.parseInt(sortOrderRaw.trim(), 10) : Number.NaN;
    const sortOrder = Number.isFinite(parsedOrder)
      ? Math.max(0, Math.min(9999, parsedOrder))
      : undefined;
    const existing = editingId ? products.find((p) => p.id === editingId) : undefined;
    const toboUnits = Math.max(1, Math.min(50, Math.floor(Number.parseInt(toboUnitsRaw || '10', 10) || 10)));

    const payload: Omit<Product, 'id' | 'usageCount'> = {
      ...(existing
        ? {
            available: existing.available,
            station: existing.station,
            isQuickBeer: existing.isQuickBeer,
            isService: existing.isService,
            optionGroups: existing.optionGroups,
            removableIngredients: existing.removableIngredients,
            extras: existing.extras,
            mixerChoices: existing.mixerChoices,
            recipe: existing.recipe,
          }
        : {}),
      nombre: trimmedName,
      categoria: finalCat,
      precioUsd: round2(price),
      stock,
      stockMinimo,
      description: trimmedDesc || undefined,
      showInPublicMenu,
      sortOrder,
      isTobo: isTobo || undefined,
      toboUnits: isTobo ? toboUnits : undefined,
      toboBeerIds: isTobo && toboBeerIds.length > 0 ? toboBeerIds : undefined,
      ...(isTobo ? { station: 'barra' as const, isQuickBeer: true } : {}),
    };

    if (editingId) {
      onUpdateProduct(editingId, payload);
    } else {
      onAddProduct(payload);
    }
    setFormOpen(false);
  };

  return (
    <div className="view-section">
      <div className="section-header">
        <div>
          <h2 className="section-title">Inventario</h2>
          <p className="section-subtitle">
            {stats.total} productos ·{' '}
            {stats.outCount > 0 ? `${stats.outCount} agotados · ` : ''}
            {stats.lowCount > 0 ? `${stats.lowCount} stock bajo` : 'Stock al día'}
          </p>
        </div>
        {canEditCatalog && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {onOpenMenuCurator && (
              <button
                type="button"
                id="btn-open-menu-curator"
                className="btn btn-secondary btn-sm"
                onClick={onOpenMenuCurator}
              >
                Menú QR
              </button>
            )}
            <button
              type="button"
              id="btn-add-product"
              className="btn btn-primary btn-sm"
              onClick={openCreateForm}
            >
              <IconPlus size={17} />
              <span>Nuevo</span>
            </button>
          </div>
        )}
      </div>

      {/* Reusable simple search bar */}
      <SearchInput
        id="inventory-search"
        value={query}
        onChange={setQuery}
        placeholder="Buscar producto..."
        ariaLabel="Buscar productos en inventario"
      />

      {/* Category & Stock Status Filter Chips */}
      <div className="chips-scroll-wrap">
        <div className="chips-scroll" role="group" aria-label="Filtrar inventario">
          <button
            type="button"
            className={`filter-chip ${filterKey === '__all__' ? 'active' : ''}`}
            onClick={() => setFilterKey('__all__')}
          >
            Todos ({stats.total})
          </button>
          <button
            type="button"
            id="filter-low-stock"
            className={`filter-chip ${filterKey === '__alerts__' ? 'active' : ''}`}
            onClick={() => setFilterKey('__alerts__')}
          >
            Bajo / Agotado ({stats.alertCount})
          </button>
          {productCategories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`filter-chip ${filterKey === cat ? 'active' : ''}`}
              onClick={() => setFilterKey(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Product Cards */}
      {filteredProducts.length === 0 ? (
        <div className="empty-state">
          <h3 className="empty-state-title">
            {products.length === 0 ? 'Sin productos' : 'Sin resultados'}
          </h3>
          {products.length === 0 && canEditCatalog && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={openCreateForm}
              style={{ marginTop: 4 }}
            >
              <IconPlus size={18} />
              <span>Nuevo producto</span>
            </button>
          )}
        </div>
      ) : (
        <div className="inventory-list" id="inventory-list">
          {filteredProducts.map((product) => {
            const isOut = product.stock === 0;
            const isLow = product.stock > 0 && product.stock <= product.stockMinimo;
            const statusClass = isOut ? 'status-out' : isLow ? 'status-low' : '';
            const priceBs = usdToBs(product.precioUsd, bcvRate);

            return (
              <article
                key={product.id}
                className={`product-card ${statusClass}`}
                id={`inv-card-${product.id}`}
              >
                <div className="product-card-head">
                  <div style={{ minWidth: 0 }}>
                    <h3 className="product-card-title">{product.nombre}</h3>
                    <div className="product-card-cat" style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', marginTop: 4 }}>
                      <span>{product.categoria}</span>
                      {product.available === false ? (
                        <span className="status-pill out">No disponible</span>
                      ) : (
                        <span className={`status-pill ${isOut ? 'out' : isLow ? 'low' : 'ok'}`}>
                          {isOut
                            ? 'Agotado'
                            : isLow
                              ? `Bajo (mín. ${product.stockMinimo})`
                              : `OK (mín. ${product.stockMinimo})`}
                        </span>
                      )}
                      {product.showInPublicMenu === false && (
                        <span className="status-pill neutral">Oculto QR</span>
                      )}
                      {product.isTobo && (
                        <span className="status-pill debt tabular">
                          Tobo x{product.toboUnits ?? 10}
                        </span>
                      )}
                    </div>
                    {(() => {
                      const links = linkedStockByProduct.get(product.id) ?? [];
                      if (links.length === 0) return null;
                      return (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                          {links.map((l) => (
                            <span
                              key={l.nombre}
                              className={`status-pill tabular ${!l.available ? 'out' : 'neutral'}`}
                              style={{ fontSize: '0.69rem' }}
                            >
                              {l.isToggle
                                ? `${l.available ? 'Depende' : 'OFF'}: ${l.nombre}`
                                : `${l.nombre} −${l.qty}`}
                            </span>
                          ))}
                        </div>
                      );
                    })()}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    {onToggleAvailable && (
                      <button
                        type="button"
                        id={`toggle-avail-${product.id}`}
                        className={`toggle-pill ${product.available !== false ? 'on' : ''}`}
                        onClick={() => onToggleAvailable(product.id)}
                        aria-pressed={product.available !== false}
                        title="Activar o desactivar disponibilidad"
                      >
                        {product.available !== false ? 'ON' : 'OFF'}
                      </button>
                    )}
                    <div className="product-card-price tabular">
                      <div className="product-card-usd">{formatUsd(product.precioUsd)}</div>
                      <div className="product-card-bs">{formatBs(priceBs)}</div>
                    </div>
                  </div>
                </div>

                <div className="stock-controls-row">
                  <div className="stock-quick-group">
                    <button
                      type="button"
                      id={`stock-minus1-${product.id}`}
                      className="stock-quick-btn tabular"
                      style={{ minWidth: 38 }}
                      disabled={product.stock === 0}
                      onClick={() => onAdjustStock(product.id, -1)}
                      aria-label={`Restar 1 al stock de ${product.nombre}`}
                    >
                      −1
                    </button>
                    <input
                      id={`stock-input-${product.id}`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      className="stock-direct-input tabular"
                      value={stockDrafts[product.id] ?? String(product.stock)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setStockDrafts((prev) => ({ ...prev, [product.id]: raw }));
                        const val = Number.parseInt(raw, 10);
                        if (Number.isFinite(val)) {
                          scheduleStockSave(product.id, Math.max(0, val));
                        } else if (raw.trim() === '') {
                          scheduleStockSave(product.id, 0);
                        }
                      }}
                      onBlur={() => {
                        flushStockInput(product.id);
                        setStockDrafts((prev) => {
                          if (!(product.id in prev)) return prev;
                          const next = { ...prev };
                          delete next[product.id];
                          return next;
                        });
                      }}
                      aria-label={`Stock de ${product.nombre}`}
                    />
                    <button
                      type="button"
                      id={`stock-plus1-${product.id}`}
                      className="stock-quick-btn tabular"
                      onClick={() => onAdjustStock(product.id, 1)}
                    >
                      +1
                    </button>
                    <button
                      type="button"
                      id={`stock-plus5-${product.id}`}
                      className="stock-quick-btn tabular"
                      onClick={() => onAdjustStock(product.id, 5)}
                    >
                      +5
                    </button>
                    <button
                      type="button"
                      id={`stock-plus10-${product.id}`}
                      className="stock-quick-btn tabular"
                      onClick={() => onAdjustStock(product.id, 10)}
                    >
                      +10
                    </button>
                  </div>

                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    {onReportWaste && (
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost"
                        style={{ color: 'var(--danger-text)', padding: '0 6px' }}
                        onClick={() => onReportWaste(product)}
                      >
                        Merma
                      </button>
                    )}
                    {onReportInternal && (
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost"
                        style={{ padding: '0 6px' }}
                        onClick={() => onReportInternal(product)}
                      >
                        Interno
                      </button>
                    )}
                    {onSaveStockItem && (canEditCatalog || canEditOptions) && (
                      <button
                        type="button"
                        id={`assign-prod-${product.id}`}
                        className="btn btn-xs btn-secondary"
                        onClick={() => setAssignProduct(product)}
                      >
                        Insumos
                      </button>
                    )}
                    {onUpdateProductOptions && (canEditCatalog || canEditOptions) && (
                      <button
                        type="button"
                        className="btn btn-xs btn-secondary"
                        onClick={() => setOptionsProduct(product)}
                      >
                        Opciones
                        {product.optionGroups && product.optionGroups.length > 0
                          ? ` (${product.optionGroups.length})`
                          : ''}
                      </button>
                    )}
                    {canEditCatalog && (
                      <button
                        type="button"
                        id={`edit-prod-${product.id}`}
                        className="icon-btn"
                        onClick={() => openEditForm(product)}
                        aria-label={`Editar ${product.nombre}`}
                      >
                        <IconEdit size={17} />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Product Sheet */}
      <BottomSheet
        open={formOpen}
        title={editingId ? 'Editar producto' : 'Nuevo producto'}
        onClose={() => setFormOpen(false)}
        id="product-form-sheet"
      >
        <form className="form-stack" onSubmit={handleSubmitForm}>
          <div className="field-group">
            <label className="field-label" htmlFor="prod-nombre">
              Nombre del producto
            </label>
            <input
              id="prod-nombre"
              type="text"
              className="field-input"
              value={nombre}
              onChange={(e) => {
                setNombre(e.target.value);
                setFormError('');
              }}
              placeholder="Ej. Cerveza Polar Pilsen"
              maxLength={60}
              autoFocus
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="prod-categoria">
              Categoría
            </label>
            <select
              id="prod-categoria"
              className="field-select"
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
              <option value="__custom__">+ Nueva categoría...</option>
            </select>
          </div>

          {categoria === '__custom__' && (
            <div className="field-group">
              <label className="field-label" htmlFor="prod-custom-cat">
                Nombre de categoría
              </label>
              <input
                id="prod-custom-cat"
                type="text"
                className="field-input"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="Ej. Entradas, Botellas..."
                maxLength={32}
              />
            </div>
          )}

          <div className="field-group">
            <label className="field-label" htmlFor="prod-precio">
              Precio en USD ($)
            </label>
            <input
              id="prod-precio"
              type="text"
              inputMode="decimal"
              className="field-input tabular"
              value={precioRaw}
              onChange={(e) => {
                setPrecioRaw(e.target.value);
                setFormError('');
              }}
              placeholder="Ej. 2.50"
            />
            {Number.isFinite(parsedPrice) && parsedPrice >= 0 && (
              <span className="field-hint tabular">
                BCV: {formatBs(usdToBs(parsedPrice, bcvRate))}
              </span>
            )}
          </div>

          <div className="form-row-2">
            <div className="field-group">
              <label className="field-label" htmlFor="prod-stock">
                Stock actual
              </label>
              <input
                id="prod-stock"
                type="number"
                inputMode="numeric"
                min={0}
                className="field-input tabular"
                value={stockRaw}
                onChange={(e) => setStockRaw(e.target.value)}
              />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="prod-stock-min">
                Stock mínimo
              </label>
              <input
                id="prod-stock-min"
                type="number"
                inputMode="numeric"
                min={0}
                className="field-input tabular"
                value={minStockRaw}
                onChange={(e) => setMinStockRaw(e.target.value)}
              />
            </div>
          </div>

          {/* Independent Public QR Menu Controls */}
          <div className="card-elevated form-stack" style={{ gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem', fontWeight: 700 }}>
              <input
                type="checkbox"
                id="prod-show-public-menu"
                checked={showInPublicMenu}
                onChange={(e) => setShowInPublicMenu(e.target.checked)}
              />
              <span>Mostrar en Menú QR</span>
            </label>
            <span className="field-hint">
              Independiente de Caja (puedes dejar maní, cigarros o tobos ON en Caja y ocultos en el QR).
            </span>
            <div className="field-group">
              <label className="field-label" htmlFor="prod-description">
                Descripción corta (opcional)
              </label>
              <input
                id="prod-description"
                type="text"
                className="field-input"
                value={descriptionRaw}
                onChange={(e) => setDescriptionRaw(e.target.value)}
                placeholder="Ej. 6 tequeños mixtos con salsa."
                maxLength={200}
              />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="prod-sort-order">
                Orden en categoría (opcional)
              </label>
              <input
                id="prod-sort-order"
                type="number"
                inputMode="numeric"
                min={0}
                max={9999}
                className="field-input tabular"
                value={sortOrderRaw}
                onChange={(e) => setSortOrderRaw(e.target.value)}
                placeholder="Automático (menor sale primero)"
              />
            </div>
          </div>

          {/* Configurable Tobo by Rounds (reads live beers dynamically — zero hardcoding) */}
          <div className="card-elevated form-stack" style={{ gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem', fontWeight: 700 }}>
              <input
                type="checkbox"
                id="prod-is-tobo"
                checked={isTobo}
                onChange={(e) => setIsTobo(e.target.checked)}
              />
              <span>Es Tobo por rondas (descuenta cervezas al entregar)</span>
            </label>
            {isTobo && (
              <>
                <div className="field-group">
                  <label className="field-label" htmlFor="prod-tobo-units">
                    Cervezas por tobo
                  </label>
                  <input
                    id="prod-tobo-units"
                    type="number"
                    min={1}
                    max={50}
                    className="field-input tabular"
                    value={toboUnitsRaw}
                    onChange={(e) => setToboUnitsRaw(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <span className="field-label">Cervezas permitidas en este tobo</span>
                  <div className="payment-wrap-chips">
                    {liveBeerCandidates.map((beer) => {
                      const checked = toboBeerIds.includes(beer.id);
                      return (
                        <button
                          key={beer.id}
                          type="button"
                          className={`filter-chip ${checked ? 'active' : ''}`}
                          onClick={() =>
                            setToboBeerIds((prev) =>
                              prev.includes(beer.id)
                                ? prev.filter((id) => id !== beer.id)
                                : [...prev, beer.id],
                            )
                          }
                        >
                          {beer.nombre}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>

          {formError && <div className="field-error">{formError}</div>}

          <div className="form-row-2">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setFormOpen(false)}
            >
              Cancelar
            </button>
            <button type="submit" id="btn-save-product" className="btn btn-primary">
              {editingId ? 'Guardar cambios' : 'Crear producto'}
            </button>
          </div>

          {editingId && (
            <div style={{ paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
              {!confirmDelete ? (
                <button
                  type="button"
                  id="btn-delete-product"
                  className="btn btn-danger btn-block"
                  onClick={() => setConfirmDelete(true)}
                >
                  <IconTrash size={17} />
                  <span>Eliminar producto</span>
                </button>
              ) : (
                <div className="form-row-2">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setConfirmDelete(false)}
                  >
                    No eliminar
                  </button>
                  <button
                    type="button"
                    id="btn-confirm-delete-product"
                    className="btn btn-danger-solid"
                    onClick={() => {
                      onDeleteProduct(editingId);
                      setFormOpen(false);
                    }}
                  >
                    Confirmar eliminar
                  </button>
                </div>
              )}
            </div>
          )}
        </form>
      </BottomSheet>
      <ProductOptionsEditorSheet
        product={optionsProduct}
        stockItems={stockItems}
        onClose={() => setOptionsProduct(null)}
        onSave={(productId, optionGroups) => {
          onUpdateProductOptions?.(productId, optionGroups);
        }}
      />
      {onSaveStockItem && (
        <ProductAssignmentSheet
          product={assignProduct}
          stockItems={stockItems}
          canManageKitchenStock={canManageKitchenStock}
          canManageBarStock={canManageBarStock}
          canManageEmpaques={canManageEmpaques}
          onClose={() => setAssignProduct(null)}
          onSaveStockItem={onSaveStockItem}
          onOpenOptionsEditor={
            onUpdateProductOptions ? (prod) => setOptionsProduct(prod) : undefined
          }
        />
      )}
    </div>
  );
}
