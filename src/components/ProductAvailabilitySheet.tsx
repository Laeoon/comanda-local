import { useMemo, useState } from 'react';
import { BottomSheet } from './BottomSheet';
import { IconCheck } from './Icons';
import { SearchInput } from './SearchInput';
import { sortCategoriesByMenuOrder } from '../data/menuCatalog.ts';
import type { Product } from '../types.ts';
import { formatUsd, normalizeText } from '../utils/format.ts';

interface ProductAvailabilitySheetProps {
  open: boolean;
  products: Product[];
  onClose: () => void;
  onToggleAvailable: (productId: string) => void;
  onActivateAll: (productIds: string[]) => void;
}

export function ProductAvailabilitySheet({
  open,
  products,
  onClose,
  onToggleAvailable,
  onActivateAll,
}: ProductAvailabilitySheetProps) {
  return (
    <BottomSheet
      open={open}
      title="Disponibilidad del menú"
      onClose={onClose}
      id="product-availability-sheet"
      variant="drawer"
    >
      {open && (
        <ProductAvailabilityBody
          products={products}
          onToggleAvailable={onToggleAvailable}
          onActivateAll={onActivateAll}
        />
      )}
    </BottomSheet>
  );
}

function ProductAvailabilityBody({
  products,
  onToggleAvailable,
  onActivateAll,
}: Omit<ProductAvailabilitySheetProps, 'open' | 'onClose'>) {
  const [query, setQuery] = useState('');
  const [filterKey, setFilterKey] = useState<string>('__all__');

  const offProducts = useMemo(
    () => products.filter((p) => p.available === false),
    [products],
  );
  const availableCount = products.length - offProducts.length;
  const offCount = offProducts.length;

  const categories = useMemo(() => {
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
        if (filterKey === '__off__' && p.available !== false) return false;
        if (filterKey !== '__all__' && filterKey !== '__off__' && p.categoria !== filterKey) {
          return false;
        }
        if (!q) return true;
        return normalizeText(p.nombre).includes(q) || normalizeText(p.categoria).includes(q);
      })
      .sort((a, b) => {
        const aOff = a.available === false ? 0 : 1;
        const bOff = b.available === false ? 0 : 1;
        if (filterKey === '__off__' && aOff !== bOff) return aOff - bOff;
        if (a.categoria !== b.categoria) return a.categoria.localeCompare(b.categoria, 'es');
        return a.nombre.localeCompare(b.nombre, 'es');
      });
  }, [products, query, filterKey]);

  return (
    <div className="form-stack">
      <SearchInput
        id="avail-search-input"
        value={query}
        onChange={setQuery}
        placeholder="Buscar producto para activar o apagar..."
        ariaLabel="Buscar producto para activar o apagar"
      />

      <div className="card-elevated avail-summary-bar">
        <div className="tabular" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="status-pill ok">Disponibles: {availableCount}</span>
          <span className={`status-pill ${offCount > 0 ? 'out' : 'neutral'}`}>
            Apagados: {offCount}
          </span>
        </div>
        {offCount > 0 && (
          <button
            type="button"
            id="btn-activate-all-products"
            className="btn btn-sm btn-primary"
            onClick={() => onActivateAll(offProducts.map((p) => p.id))}
          >
            <IconCheck size={16} />
            <span>Activar todos ({offCount})</span>
          </button>
        )}
      </div>

      <div className="chips-scroll" role="group" aria-label="Filtrar disponibilidad">
        <button
          type="button"
          id="avail-filter-all"
          className={`filter-chip ${filterKey === '__all__' ? 'active' : ''}`}
          onClick={() => setFilterKey('__all__')}
        >
          Todos ({products.length})
        </button>
        <button
          type="button"
          id="avail-filter-off"
          className={`filter-chip ${filterKey === '__off__' ? 'active-danger' : ''}`}
          onClick={() => setFilterKey('__off__')}
        >
          Apagados ({offCount})
        </button>
        {categories.map((cat) => (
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

      {filteredProducts.length === 0 ? (
        <div className="empty-state" style={{ padding: '22px 12px' }}>
          <h3 className="empty-state-title">
            {filterKey === '__off__' ? 'Todo el menú está activo' : 'Sin coincidencias'}
          </h3>
        </div>
      ) : (
        <div className="avail-grid" id="avail-products-list">
          {filteredProducts.map((product) => {
            const isAvailable = product.available !== false;
            const stationLabel =
              product.station === 'cocina'
                ? 'Cocina'
                : product.station === 'barra'
                  ? 'Barra'
                  : '';
            return (
              <div
                key={product.id}
                className={`avail-row ${isAvailable ? 'is-on' : 'is-off'}`}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="avail-row-name">{product.nombre}</div>
                  <div className="avail-row-meta tabular">
                    <span>{product.categoria}</span>
                    {stationLabel && <span className="avail-station-tag">{stationLabel}</span>}
                    <span>{formatUsd(product.precioUsd)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  id={`avail-toggle-${product.id}`}
                  aria-pressed={isAvailable}
                  className={`avail-toggle-btn ${isAvailable ? 'on' : 'off'}`}
                  onClick={() => onToggleAvailable(product.id)}
                >
                  {isAvailable ? 'Disponible' : 'Apagado'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
