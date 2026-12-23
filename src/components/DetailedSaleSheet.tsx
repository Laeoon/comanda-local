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
import { BottomSheet } from './BottomSheet';
import { IconAlert, IconCheck } from './Icons';
import { PaymentCollector, type PendingReceiptUpload } from './PaymentCollector';
import { SearchInput } from './SearchInput';

interface DetailedSaleSheetProps {
  open: boolean;
  products: Product[];
  bcvRate: number;
  paymentChannels: PaymentChannelConfig[];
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

export function DetailedSaleSheet({
  open,
  products,
  bcvRate,
  paymentChannels,
  onClose,
  onConfirmDetailedSale,
}: DetailedSaleSheetProps) {
  return (
    <BottomSheet
      open={open}
      title="Cobro Detallado"
      onClose={onClose}
      id="detailed-sale-sheet"
    >
      {open && (
        <DetailedSaleFlow
          products={products}
          bcvRate={bcvRate}
          paymentChannels={paymentChannels}
          onClose={onClose}
          onConfirmDetailedSale={onConfirmDetailedSale}
        />
      )}
    </BottomSheet>
  );
}

function DetailedSaleFlow({
  products,
  bcvRate,
  paymentChannels,
  onClose,
  onConfirmDetailedSale,
}: Omit<DetailedSaleSheetProps, 'open'>) {
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<'pick' | 'pay'>('pick');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('__top__');
  const [cart, setCart] = useState<TabItem[]>([]);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (step !== 'pay') return;
    return pushBackOverlay('detailed-sale-pay', () => {
      setStep('pick');
    });
  }, [step]);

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

  if (step === 'pay') {
    return (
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
            <div style={{ fontSize: '1.9rem', fontWeight: 900, lineHeight: 1.15 }}>
              {formatUsd(totals.usd)}
            </div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--lagoon-strong)', marginTop: 2 }}>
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
                onClose();
              }
            } finally {
              setSaving(false);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div className="form-stack">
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

      {/* Selected quick items */}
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

      {/* Category pills (hidden while typing) */}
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

      {/* Quick Product Grid */}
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

      {/* Sticky Proceed to Payment CTA */}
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
  );
}
