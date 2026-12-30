import { useMemo, useState } from 'react';
import { BottomSheet } from './BottomSheet';
import { IconCheck } from './Icons';
import { isMixerChoiceAvailable } from '../data/inventory.ts';
import type { MixerChoice, Product, SelectedExtra, StockItem } from '../types.ts';
import { formatBs, formatUsd, round2, usdToBs } from '../utils/format.ts';

export interface ModifiedOrderSelection {
  quantity: number;
  removed: string[];
  extras: SelectedExtra[];
  mixer?: MixerChoice;
  note: string;
}

export interface InitialModifierSelection {
  quantity?: number;
  removed?: string[];
  extras?: SelectedExtra[];
  mixerLabel?: string;
  note?: string;
}

interface ItemModifierSheetProps {
  product: Product | null;
  products?: Product[];
  stockItems?: StockItem[];
  bcvRate: number;
  initialSelection?: InitialModifierSelection;
  confirmVerb?: string;
  selectionKey?: string;
  onClose: () => void;
  onConfirm: (product: Product, selection: ModifiedOrderSelection) => void;
}

export function ItemModifierSheet({
  product,
  products = [],
  stockItems = [],
  bcvRate,
  initialSelection,
  confirmVerb = 'Agregar a cuenta',
  selectionKey,
  onClose,
  onConfirm,
}: ItemModifierSheetProps) {
  return (
    <BottomSheet
      open={Boolean(product)}
      title={product ? product.nombre : 'Opciones'}
      onClose={onClose}
      id="item-modifier-sheet"
    >
      {product && (
        <ItemModifierBody
          key={selectionKey ?? product.id}
          product={product}
          products={products}
          stockItems={stockItems}
          bcvRate={bcvRate}
          initialSelection={initialSelection}
          confirmVerb={confirmVerb}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      )}
    </BottomSheet>
  );
}

function ItemModifierBody({
  product,
  products,
  stockItems,
  bcvRate,
  initialSelection,
  confirmVerb,
  onClose,
  onConfirm,
}: {
  product: Product;
  products: Product[];
  stockItems: StockItem[];
  bcvRate: number;
  initialSelection?: InitialModifierSelection;
  confirmVerb: string;
  onClose: () => void;
  onConfirm: (product: Product, selection: ModifiedOrderSelection) => void;
}) {
  const [qty, setQty] = useState(() => Math.max(1, initialSelection?.quantity ?? 1));
  const [removed, setRemoved] = useState<string[]>(() => initialSelection?.removed ?? []);
  const [selectedExtraIds, setSelectedExtraIds] = useState<string[]>(() =>
    (initialSelection?.extras ?? []).map((e) => e.id),
  );
  const [selectedMixerId, setSelectedMixerId] = useState<string>(() => {
    if (initialSelection?.mixerLabel) {
      const match = product.mixerChoices?.find((m) => m.label === initialSelection.mixerLabel);
      if (match) return match.id;
    }
    const firstAvail = product.mixerChoices?.find((m) =>
      isMixerChoiceAvailable(m, products, stockItems),
    );
    return firstAvail?.id ?? product.mixerChoices?.[0]?.id ?? '';
  });
  const [note, setNote] = useState(() => initialSelection?.note ?? '');

  const selectedExtras = useMemo(
    () => (product.extras ?? []).filter((e) => selectedExtraIds.includes(e.id)),
    [product.extras, selectedExtraIds],
  );

  const selectedMixer = useMemo(
    () => (product.mixerChoices ?? []).find((m) => m.id === selectedMixerId),
    [product.mixerChoices, selectedMixerId],
  );

  const unitUsd = useMemo(() => {
    const extrasSum = selectedExtras.reduce((sum, e) => sum + e.priceUsd, 0);
    return round2(product.precioUsd + extrasSum);
  }, [product.precioUsd, selectedExtras]);

  const totalUsd = round2(unitUsd * qty);
  const totalBs = usdToBs(totalUsd, bcvRate);

  const toggleRemoved = (ing: string) => {
    setRemoved((prev) =>
      prev.includes(ing) ? prev.filter((item) => item !== ing) : [...prev, ing],
    );
  };

  const toggleExtra = (id: string) => {
    setSelectedExtraIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  return (
    <div className="form-stack">
      {/* Quantity & Price Header */}
      <div
        className="card-elevated tabular"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}
      >
        <div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 700 }}>
            {product.categoria}
          </div>
          <div style={{ fontSize: '1.15rem', fontWeight: 900 }}>{formatUsd(totalUsd)}</div>
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--lagoon-strong)' }}>
            {formatBs(totalBs)}
          </div>
        </div>
        <div className="qty-stepper">
          <button
            type="button"
            className="qty-btn"
            onClick={() => setQty((q) => Math.max(1, q - 1))}
            aria-label="Restar 1"
          >
            −
          </button>
          <span className="qty-value tabular">{qty}</span>
          <button
            type="button"
            className="qty-btn plus"
            onClick={() => setQty((q) => q + 1)}
            aria-label="Sumar 1"
          >
            +
          </button>
        </div>
      </div>

      {/* Bottle Service Mixers (same fixed base price) */}
      {product.mixerChoices && product.mixerChoices.length > 0 && (
        <div className="field-group">
          <span className="field-label">Mezclador incluido (mismo precio)</span>
          <div className="payment-wrap-chips">
            {product.mixerChoices.map((mix) => {
              const active = selectedMixerId === mix.id;
              const available = isMixerChoiceAvailable(mix, products, stockItems);
              return (
                <button
                  key={mix.id}
                  type="button"
                  id={`mod-mixer-${mix.id}`}
                  disabled={!available && !active}
                  className={`filter-chip ${active ? 'active' : ''} ${!available ? 'opacity-50' : ''}`}
                  onClick={() => {
                    if (available) setSelectedMixerId(mix.id);
                  }}
                >
                  {available ? mix.label : `${mix.label} (OFF)`}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Food Removable Ingredients */}
      {product.removableIngredients && product.removableIngredients.length > 0 && (
        <div className="field-group">
          <span className="field-label">Quitar ingredientes</span>
          <div className="payment-wrap-chips">
            {product.removableIngredients.map((ing) => {
              const active = removed.includes(ing);
              return (
                <button
                  key={ing}
                  type="button"
                  className={`filter-chip ${active ? 'active-danger' : ''}`}
                  onClick={() => toggleRemoved(ing)}
                >
                  {active ? `Sin ${ing}` : ing}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Paid Extras */}
      {product.extras && product.extras.length > 0 && (
        <div className="field-group">
          <span className="field-label">Extras (se cobran aparte)</span>
          <div className="payment-wrap-chips">
            {product.extras.map((extra) => {
              const active = selectedExtraIds.includes(extra.id);
              return (
                <button
                  key={extra.id}
                  type="button"
                  id={`mod-extra-${extra.id}`}
                  className={`filter-chip tabular ${active ? 'active' : ''}`}
                  onClick={() => toggleExtra(extra.id)}
                >
                  + {extra.label} ({formatUsd(extra.priceUsd)})
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Free Note */}
      <div className="field-group">
        <label className="field-label" htmlFor="mod-note-input">
          Nota (opcional)
        </label>
        <input
          id="mod-note-input"
          type="text"
          className="field-input"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={
            product.station === 'cocina'
              ? 'Ej. Pan de batata, término medio, salsa aparte…'
              : 'Ej. Con mucho hielo, sin limón…'
          }
          maxLength={90}
        />
      </div>

      <div className="collector-sticky-cta">
        <button
          type="button"
          id="btn-confirm-modifier"
          className="btn btn-lg btn-primary btn-block tabular"
          onClick={() => {
            onConfirm(product, {
              quantity: qty,
              removed,
              extras: selectedExtras,
              mixer: selectedMixer,
              note: note.trim(),
            });
            onClose();
          }}
        >
          <IconCheck size={19} />
          <span>{confirmVerb} · {formatUsd(totalUsd)}</span>
        </button>
      </div>
    </div>
  );
}
