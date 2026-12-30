import { useMemo } from 'react';
import { getEffectiveProductAvailability } from '../../data/inventory.ts';
import { sortCategoriesByMenuOrder } from '../../data/menuCatalog.ts';
import { canWaiterAddProductAfterFirstRound } from '../../types.ts';
import type { OpenTab, Product, StockItem } from '../../types.ts';
import { formatBs, formatUsd, usdToBs } from '../../utils/format.ts';
import { productHasModifiers } from './comandaHelpers';

interface ComandaCatalogColumnProps {
  products: Product[];
  stockItems?: StockItem[];
  activeTab: OpenTab | null;
  bcvRate: number;
  quickCategory: string;
  onChangeQuickCategory: (category: string) => void;
  canToggleProducts: boolean;
  waiterLockedAfterFirstRound?: boolean;
  offProductsCount: number;
  onOpenAvailability?: () => void;
  canAddModified: boolean;
  onPickProduct: (product: Product) => void;
  onQuickDecrementProduct?: (tabId: string, productId: string) => void;
  onOpenModifiers: (product: Product) => void;
}

export function ComandaCatalogColumn({
  products,
  stockItems = [],
  activeTab,
  bcvRate,
  quickCategory,
  onChangeQuickCategory,
  canToggleProducts,
  waiterLockedAfterFirstRound = false,
  offProductsCount,
  onOpenAvailability,
  canAddModified,
  onPickProduct,
  onQuickDecrementProduct,
  onOpenModifiers,
}: ComandaCatalogColumnProps) {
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
        const aOff = getEffectiveProductAvailability(a, stockItems).available ? 0 : 1;
        const bOff = getEffectiveProductAvailability(b, stockItems).available ? 0 : 1;
        if (aOff !== bOff) return aOff - bOff;
        return b.usageCount - a.usageCount || a.nombre.localeCompare(b.nombre, 'es');
      });
    return quickCategory === '__top__' ? sorted.slice(0, 16) : sorted;
  }, [products, stockItems, quickCategory]);

  const activeTabQtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    if (!activeTab) return map;
    for (const item of activeTab.items) {
      map.set(item.productId, (map.get(item.productId) ?? 0) + item.cantidad);
    }
    return map;
  }, [activeTab]);

  return (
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
              onClick={() => onChangeQuickCategory('__top__')}
            >
              Más usados
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`filter-chip ${quickCategory === cat ? 'active' : ''}`}
                onClick={() => onChangeQuickCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="quick-products-grid">
          {quickProducts.map((product) => {
            const avail = getEffectiveProductAvailability(product, stockItems);
            const isWaiterBlocked =
              waiterLockedAfterFirstRound && !canWaiterAddProductAfterFirstRound(product);
            const isUnavailable = !avail.available;
            const isOut = product.stock === 0 || isUnavailable || isWaiterBlocked;
            const isLow =
              !isUnavailable && !isWaiterBlocked && product.stock > 0 && product.stock <= product.stockMinimo;
            const priceBs = usdToBs(product.precioUsd, bcvRate);
            const inTabQty = activeTabQtyByProduct.get(product.id) ?? 0;
            const hasMods = productHasModifiers(product);
            const showMinusBtn =
              !waiterLockedAfterFirstRound &&
              inTabQty > 0 &&
              Boolean(activeTab && onQuickDecrementProduct);
            const showOptBtn = !isUnavailable && !isWaiterBlocked && hasMods && canAddModified;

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
                  onClick={() => onPickProduct(product)}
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
                      <span className="status-pill out">
                        {avail.blockedByStockNames.length > 0
                          ? `OFF · ${avail.blockedByStockNames[0]}`
                          : 'OFF'}
                      </span>
                    ) : isWaiterBlocked ? (
                      <span className="status-pill neutral">Solo Caja</span>
                    ) : !product.isTobo && (isOut || isLow) ? (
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
                        onClick={() => onOpenModifiers(product)}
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
  );
}
