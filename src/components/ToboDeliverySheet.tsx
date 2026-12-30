import { useMemo, useState } from 'react';
import { BottomSheet } from './BottomSheet';
import { IconCheck } from './Icons';
import { getEffectiveProductAvailability } from '../data/inventory.ts';
import { applyToboDeliveryRound } from '../data/options.ts';
import type { Product, StockItem, ToboRoundBeer } from '../types.ts';

interface ToboDeliverySheetProps {
  open: boolean;
  title: string;
  totalUnits: number;
  deliveredUnits: number;
  allowedBeerIds: string[];
  products: Product[];
  stockItems: StockItem[];
  onClose: () => void;
  onConfirmRound: (beers: ToboRoundBeer[]) => void;
  /** Optional shortcut shown when starting a brand new Tobo (deliveredUnits === 0) */
  allowLeavePending?: boolean;
  onLeavePending?: () => void;
}

export function ToboDeliverySheet({
  open,
  title,
  totalUnits,
  deliveredUnits,
  allowedBeerIds,
  products,
  stockItems,
  onClose,
  onConfirmRound,
  allowLeavePending = false,
  onLeavePending,
}: ToboDeliverySheetProps) {
  return (
    <BottomSheet open={open} title={title} onClose={onClose} id="tobo-delivery-sheet">
      {open && (
        <ToboDeliveryBody
          key={`${title}-${deliveredUnits}-${totalUnits}`}
          totalUnits={totalUnits}
          deliveredUnits={deliveredUnits}
          allowedBeerIds={allowedBeerIds}
          products={products}
          stockItems={stockItems}
          allowLeavePending={allowLeavePending}
          onClose={onClose}
          onConfirmRound={onConfirmRound}
          onLeavePending={onLeavePending}
        />
      )}
    </BottomSheet>
  );
}

function ToboDeliveryBody({
  totalUnits,
  deliveredUnits,
  allowedBeerIds,
  products,
  stockItems,
  allowLeavePending,
  onClose,
  onConfirmRound,
  onLeavePending,
}: Omit<ToboDeliverySheetProps, 'open' | 'title'>) {
  const remaining = Math.max(0, totalUnits - deliveredUnits);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState('');

  const allowedBeers = useMemo(() => {
    const productMap = new Map(products.map((p) => [p.id, p]));
    return allowedBeerIds
      .map((id) => productMap.get(id))
      .filter((p): p is Product => Boolean(p));
  }, [allowedBeerIds, products]);

  const roundTotal = useMemo(
    () => allowedBeers.reduce((sum, beer) => sum + (counts[beer.id] ?? 0), 0),
    [allowedBeers, counts],
  );

  const setBeerCount = (beerId: string, nextVal: number) => {
    setError('');
    setCounts((prev) => {
      const currentOthers = allowedBeers.reduce(
        (sum, b) => (b.id === beerId ? sum : sum + (prev[b.id] ?? 0)),
        0,
      );
      const maxForThis = Math.max(0, remaining - currentOthers);
      const clamped = Math.max(0, Math.min(maxForThis, nextVal));
      return { ...prev, [beerId]: clamped };
    });
  };

  const handleFillAllWith = (beerId: string) => {
    setError('');
    const next: Record<string, number> = {};
    for (const b of allowedBeers) {
      next[b.id] = b.id === beerId ? remaining : 0;
    }
    setCounts(next);
  };

  const handleSubmit = () => {
    const beers: ToboRoundBeer[] = allowedBeers
      .map((b) => ({ productId: b.id, label: b.nombre, qty: counts[b.id] ?? 0 }))
      .filter((b) => b.qty > 0);
    const check = applyToboDeliveryRound({
      currentDelivered: deliveredUnits,
      totalUnits,
      allowedBeerIds,
      beers,
      byName: '',
      atIso: new Date().toISOString(),
    });
    if (!check.ok) {
      setError(check.error ?? 'Revisa las cantidades.');
      return;
    }
    onConfirmRound(beers);
    onClose();
  };

  return (
    <div className="form-stack">
      <div className="card-elevated tabular" style={{ textAlign: 'center', padding: '12px' }}>
        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 700 }}>
          Progreso del tobo
        </div>
        <div style={{ fontSize: '1.45rem', fontWeight: 900, marginTop: 2 }}>
          {deliveredUnits} / {totalUnits} entregadas
        </div>
        <div style={{ fontSize: '0.82rem', color: 'var(--lagoon-strong)', fontWeight: 700 }}>
          Por entregar: {remaining} · En esta tanda: {roundTotal}
        </div>
      </div>

      {remaining > 0 && allowedBeers.length > 0 && (
        <div className="field-group">
          <span className="field-label">Atajo: completar las {remaining} con</span>
          <div className="payment-wrap-chips">
            {allowedBeers.map((beer) => {
              const avail = getEffectiveProductAvailability(beer, stockItems);
              return (
                <button
                  key={`fill_${beer.id}`}
                  type="button"
                  disabled={!avail.available}
                  className="filter-chip"
                  onClick={() => handleFillAllWith(beer.id)}
                >
                  {beer.nombre}
                  {!avail.available ? ' (OFF)' : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="form-stack" style={{ gap: 8 }}>
        {allowedBeers.map((beer) => {
          const avail = getEffectiveProductAvailability(beer, stockItems);
          const qty = counts[beer.id] ?? 0;
          return (
            <div
              key={beer.id}
              className="card-elevated"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '10px 12px',
                opacity: avail.available ? 1 : 0.55,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: '0.92rem' }}>{beer.nombre}</div>
                <div className="tabular" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  {avail.available ? `Stock: ${beer.stock}` : 'Agotado (OFF)'}
                </div>
              </div>
              <div className="qty-stepper">
                <button
                  type="button"
                  className="qty-btn"
                  disabled={qty === 0}
                  onClick={() => setBeerCount(beer.id, qty - 1)}
                  aria-label={`Restar 1 ${beer.nombre}`}
                >
                  −
                </button>
                <span className="qty-value tabular">{qty}</span>
                <button
                  type="button"
                  className="qty-btn plus"
                  disabled={!avail.available || roundTotal >= remaining}
                  onClick={() => setBeerCount(beer.id, qty + 1)}
                  aria-label={`Sumar 1 ${beer.nombre}`}
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {error && (
        <div className="banner danger" role="alert">
          <span>{error}</span>
        </div>
      )}

      <div className="form-stack" style={{ gap: 8 }}>
        <button
          type="button"
          id="btn-confirm-tobo-round"
          className="btn btn-lg btn-primary btn-block tabular"
          disabled={roundTotal === 0}
          onClick={handleSubmit}
        >
          <IconCheck size={18} />
          <span>Entregar {roundTotal} cerveza{roundTotal === 1 ? '' : 's'}</span>
        </button>

        {allowLeavePending && onLeavePending && deliveredUnits === 0 && (
          <button
            type="button"
            id="btn-tobo-leave-pending"
            className="btn btn-secondary btn-block"
            onClick={() => {
              onLeavePending();
              onClose();
            }}
          >
            Agregar por rondas (0/{totalUnits} ahora)
          </button>
        )}
      </div>
    </div>
  );
}
