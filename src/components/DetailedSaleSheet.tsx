import { useEffect, useMemo, useRef, useState } from 'react';
import { sortCategoriesByMenuOrder } from '../data/menuCatalog.ts';
import type {
  PaymentAllocation,
  PaymentChannelConfig,
  PaymentChannelId,
  Product,
  TabItem,
} from '../types.ts';
import { pushBackOverlay } from '../utils/backNavigation.ts';
import {
  formatBs,
  formatRate,
  formatUsd,
  normalizeText,
  round2,
  usdToBs,
} from '../utils/format.ts';
import { IconAlert, IconCheck, IconClose, IconTrash } from './Icons';
import { PaymentCollector, type PendingReceiptUpload } from './PaymentCollector';
import { SearchInput } from './SearchInput';

interface DetailedSaleSheetProps {
  open: boolean;
  products: Product[];
  bcvRate: number;
  paymentChannels: PaymentChannelConfig[];
  onOpen: () => void;
  onClose: () => void;
  onConfirmDetailedSale: (
    items: TabItem[],
    note: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ) => void | Promise<boolean>;
}

/**
 * Non-blocking lateral drawer for quick walk-up sales ("Detallado").
 * - No modal backdrop: cashiers can keep operating Mesas, Comanda, Caja, etc. while open.
 * - Cart, note, and step persist when minimized so users can multitask and return in 1 tap.
 */
export function DetailedSaleSheet({
  open,
  products,
  bcvRate,
  paymentChannels,
  onOpen,
  onClose,
  onConfirmDetailedSale,
}: DetailedSaleSheetProps) {
  const searchRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [step, setStep] = useState<'pick' | 'pay'>('pick');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('__top__');
  const [cart, setCart] = useState<TabItem[]>([]);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const resetSale = () => {
    setStep('pick');
    setQuery('');
    setCart([]);
    setNote('');
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('[role="dialog"], .sheet-backdrop, [data-panel="drawer"]')) return;
      onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    const releaseBack = pushBackOverlay('detailed-sale-drawer', () => {
      onCloseRef.current();
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      releaseBack();
    };
  }, [open]);

  useEffect(() => {
    if (!open || step !== 'pay') return;
    return pushBackOverlay('detailed-sale-pay', () => {
      setStep('pick');
    });
  }, [open, step]);

  const productMap = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.categoria) set.add(p.categoria);
    }
    return sortCategoriesByMenuOrder(set);
  }, [products]);

  const displayedProducts = useMemo(() => {
    const q = normalizeText(query);
    if (q) {
      return products
        .filter((p) => normalizeText(p.nombre).includes(q))
        .sort((a, b) => {
          const aStarts = normalizeText(a.nombre).startsWith(q) ? 1 : 0;
          const bStarts = normalizeText(b.nombre).startsWith(q) ? 1 : 0;
          if (aStarts !== bStarts) return bStarts - aStarts;
          return b.usageCount - a.usageCount || a.nombre.localeCompare(b.nombre, 'es');
        })
        .slice(0, 6);
    }
    if (category === '__top__') {
      return [...products]
        .sort((a, b) => b.usageCount - a.usageCount || a.nombre.localeCompare(b.nombre, 'es'))
        .slice(0, 8);
    }
    return products
      .filter((p) => p.categoria === category)
      .sort((a, b) => b.usageCount - a.usageCount || a.nombre.localeCompare(b.nombre, 'es'))
      .slice(0, 10);
  }, [products, query, category]);

  const addProduct = (product: Product) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        return prev.map((i) =>
          i.productId === product.id
            ? { ...i, nombre: product.nombre, precioUsd: product.precioUsd, cantidad: i.cantidad + 1 }
            : i,
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          nombre: product.nombre,
          precioUsd: product.precioUsd,
          cantidad: 1,
        },
      ];
    });
    if (query) {
      setQuery('');
      requestAnimationFrame(() => searchRef.current?.focus());
    }
  };

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.productId === productId ? { ...i, cantidad: i.cantidad + delta } : i))
        .filter((i) => i.cantidad > 0),
    );
  };

  const totals = useMemo(() => {
    let units = 0;
    let usd = 0;
    let hasStockWarn = false;
    for (const item of cart) {
      units += item.cantidad;
      usd = round2(usd + round2(item.precioUsd * item.cantidad));
      const prod = productMap.get(item.productId);
      if (prod && item.cantidad > prod.stock) {
        hasStockWarn = true;
      }
    }
    return { units, usd, bs: usdToBs(usd, bcvRate), hasStockWarn };
  }, [cart, productMap, bcvRate]);

  if (!open && cart.length === 0) {
    return null;
  }

  return (
    <>
      {!open && cart.length > 0 && (
        <button
          type="button"
          id="detailed-minimized-pill"
          className="detailed-minimized-pill tabular"
          onClick={onOpen}
          aria-label={`Reabrir cobro detallado pendiente (${totals.units} uds, ${formatUsd(totals.usd)})`}
        >
          <span className="detailed-pill-dot" aria-hidden="true" />
          <span>
            Detallado · <strong>{totals.units}</strong> uds · <strong>{formatUsd(totals.usd)}</strong>
          </span>
        </button>
      )}

      {open && (
        <aside
          className="detailed-drawer"
          id="detailed-sale-sheet"
          role="region"
          aria-label="Cobro Detallado"
        >
          <div className="detailed-drawer-header">
            <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 className="sheet-title" style={{ margin: 0 }}>
                Detallado
              </h2>
              {cart.length > 0 && (
                <span className="status-pill ok tabular">
                  {totals.units} uds · {formatUsd(totals.usd)}
                </span>
              )}
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
              {cart.length > 0 && (
                <button
                  type="button"
                  id="btn-detailed-clear"
                  className="btn btn-xs btn-ghost"
                  style={{ color: 'var(--danger-text)' }}
                  onClick={resetSale}
                  aria-label="Vaciar cobro detallado"
                >
                  <IconTrash size={14} />
                  <span>Vaciar</span>
                </button>
              )}
              <button
                type="button"
                id="btn-detailed-minimize"
                className="icon-btn"
                onClick={onClose}
                aria-label="Minimizar Cobro Detallado"
                title={cart.length > 0 ? 'Minimizar (mantiene los productos)' : 'Cerrar'}
              >
                <IconClose size={20} />
              </button>
            </div>
          </div>

          <div className="detailed-drawer-body">
            {step === 'pay' ? (
              <div className="form-stack">
                <div className="card-elevated tabular" style={{ padding: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="status-pill ok">Detallado</span>
                    <button
                      type="button"
                      id="btn-detailed-back-pick"
                      className="btn btn-xs btn-ghost"
                      onClick={() => setStep('pick')}
                    >
                      ← Editar productos
                    </button>
                  </div>
                  <div style={{ textAlign: 'center', marginTop: 6 }}>
                    <div style={{ fontSize: '1.85rem', fontWeight: 900, lineHeight: 1.15 }}>
                      {formatUsd(totals.usd)}
                    </div>
                    <div style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--lagoon-strong)', marginTop: 2 }}>
                      {formatBs(totals.bs)}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 5 }}>
                      Tasa BCV: <strong>Bs {formatRate(bcvRate)}</strong> ·{' '}
                      {cart.map((i) => `${i.cantidad}× ${i.nombre}`).join(' · ')}
                    </div>
                  </div>
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="detailed-note-input">
                    Referencia (opcional)
                  </label>
                  <input
                    id="detailed-note-input"
                    type="text"
                    className="field-input"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Ej. Barra, Para llevar..."
                    maxLength={32}
                  />
                </div>

                <PaymentCollector
                  key={`det-${totals.usd}-${bcvRate}`}
                  channels={paymentChannels}
                  totalUsd={totals.usd}
                  totalBs={totals.bs}
                  bcvRate={bcvRate}
                  allowDebt={false}
                  busy={saving}
                  confirmPaidLabel={saving ? 'Registrando…' : 'Confirmar cobro'}
                  onConfirmPaid={async (payments, tipUsd, tipBs, tipChannelId, receiptUploads) => {
                    if (saving) return;
                    setSaving(true);
                    try {
                      const result = await onConfirmDetailedSale(
                        cart,
                        note.trim(),
                        payments,
                        tipUsd,
                        tipBs,
                        tipChannelId,
                        receiptUploads,
                      );
                      if (result !== false) {
                        resetSale();
                        onClose();
                      }
                    } finally {
                      setSaving(false);
                    }
                  }}
                />
              </div>
            ) : (
              <div className="form-stack">
                <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                  Panel lateral libre: puedes seguir usando Caja o Mesas mientras armas este cobro.
                </p>

                <SearchInput
                  id="detailed-search"
                  inputRef={searchRef}
                  value={query}
                  onChange={setQuery}
                  placeholder="Buscar producto (+1)..."
                  ariaLabel="Buscar producto para cobro detallado"
                />

                {totals.hasStockWarn && (
                  <div className="banner warn">
                    <IconAlert size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>Algunos productos superan el stock disponible.</span>
                  </div>
                )}

                {cart.length > 0 && (
                  <div className="card-elevated form-stack" style={{ gap: 7 }} id="detailed-cart-list">
                    {cart.map((item) => {
                      const subUsd = round2(item.precioUsd * item.cantidad);
                      return (
                        <div
                          key={item.productId}
                          id={`detailed-item-${item.productId}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: '0.88rem', fontWeight: 700 }}>{item.nombre}</div>
                            <div className="tabular" style={{ fontSize: '0.75rem', color: 'var(--lagoon-strong)', fontWeight: 700 }}>
                              {formatUsd(subUsd)} · {formatBs(usdToBs(subUsd, bcvRate))}
                            </div>
                          </div>
                          <div className="qty-stepper">
                            <button
                              type="button"
                              id={`detailed-minus-${item.productId}`}
                              className={`qty-btn ${item.cantidad === 1 ? 'minus-remove' : ''}`}
                              style={{ width: 34, height: 34 }}
                              onClick={() => updateQty(item.productId, -1)}
                              aria-label={`Restar 1 ${item.nombre}`}
                            >
                              −
                            </button>
                            <span className="qty-value tabular">{item.cantidad}</span>
                            <button
                              type="button"
                              id={`detailed-plus-${item.productId}`}
                              className="qty-btn plus"
                              style={{ width: 34, height: 34 }}
                              onClick={() => updateQty(item.productId, 1)}
                              aria-label={`Sumar 1 ${item.nombre}`}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {!query.trim() && (
                  <div className="payment-wrap-chips">
                    <button
                      type="button"
                      className={`filter-chip ${category === '__top__' ? 'active' : ''}`}
                      onClick={() => setCategory('__top__')}
                    >
                      Más usados
                    </button>
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        className={`filter-chip ${category === cat ? 'active' : ''}`}
                        onClick={() => setCategory(cat)}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                )}

                {displayedProducts.length === 0 ? (
                  <div className="empty-state" style={{ padding: '18px 14px' }}>
                    <h4 className="empty-state-title">Sin resultados</h4>
                  </div>
                ) : (
                  <div className="quick-products-grid">
                    {displayedProducts.map((product) => {
                      const isOut = product.stock === 0;
                      const isLow = product.stock > 0 && product.stock <= product.stockMinimo;
                      return (
                        <button
                          key={product.id}
                          type="button"
                          id={`detailed-pick-${product.id}`}
                          className={`quick-product-btn ${isOut ? 'out-of-stock' : ''}`}
                          onClick={() => addProduct(product)}
                        >
                          <div className="quick-product-name">{product.nombre}</div>
                          <div className="quick-product-foot tabular">
                            <div>
                              <div className="quick-product-usd">{formatUsd(product.precioUsd)}</div>
                              <div className="quick-product-bs">
                                {formatBs(usdToBs(product.precioUsd, bcvRate))}
                              </div>
                            </div>
                            {(isOut || isLow) && (
                              <span className={`status-pill tabular ${isOut ? 'out' : 'low'}`}>
                                {isOut ? '0' : `${product.stock}`}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="collector-sticky-cta">
                  <button
                    type="button"
                    id="btn-detailed-go-pay"
                    className="btn btn-lg btn-primary btn-block tabular"
                    disabled={cart.length === 0}
                    onClick={() => setStep('pay')}
                  >
                    <IconCheck size={19} />
                    <span>
                      {cart.length === 0
                        ? 'Selecciona productos'
                        : `Cobrar · ${formatUsd(totals.usd)} (${totals.units} uds)`}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>
      )}
    </>
  );
}
