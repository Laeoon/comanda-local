import { useMemo, useState } from 'react';
import { BottomSheet } from './BottomSheet';
import { IconAlert, IconCheck } from './Icons';
import { isMixerChoiceAvailable } from '../data/inventory.ts';
import {
  computeOptionPriceDeltaUsd,
  isOptionChoiceAvailable,
  isOptionGroupSatisfied,
} from '../data/options.ts';
import type {
  MixerChoice,
  Product,
  ProductOptionGroup,
  SelectedExtra,
  SelectedProductOption,
  StockItem,
} from '../types.ts';
import { formatBs, formatUsd, round2, usdToBs } from '../utils/format.ts';

export interface ModifiedOrderSelection {
  quantity: number;
  removed: string[];
  extras: SelectedExtra[];
  selectedOptions?: SelectedProductOption[];
  mixer?: MixerChoice;
  note: string;
}

export interface InitialModifierSelection {
  quantity?: number;
  removed?: string[];
  extras?: SelectedExtra[];
  selectedOptions?: SelectedProductOption[];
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
  onReportWaste?: (reason: string, quantity: number, note?: string) => void;
}

const ITEM_WASTE_REASONS = [
  'Quemado / dañado',
  'Botella partida',
  'Congelada / mala',
  'Devuelto por cliente',
  'Error de preparación',
  'Otro',
];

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
  onReportWaste,
}: ItemModifierSheetProps) {
  return (
    <BottomSheet
      open={Boolean(product)}
      title={product ? product.nombre : 'Opciones'}
      onClose={onClose}
      id="item-modifier-sheet"
      variant="drawer"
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
          onReportWaste={onReportWaste}
        />
      )}
    </BottomSheet>
  );
}

function buildInitialGroupCounts(
  groups: readonly ProductOptionGroup[],
  initialSelected?: readonly SelectedProductOption[],
): Record<string, Record<string, number>> {
  const result: Record<string, Record<string, number>> = {};
  for (const g of groups) {
    const map: Record<string, number> = {};
    for (const opt of initialSelected ?? []) {
      if (opt.groupId === g.id && opt.qty > 0) {
        map[opt.choiceId] = opt.qty;
      }
    }
    result[g.id] = map;
  }
  return result;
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
  onReportWaste,
}: {
  product: Product;
  products: Product[];
  stockItems: StockItem[];
  bcvRate: number;
  initialSelection?: InitialModifierSelection;
  confirmVerb: string;
  onClose: () => void;
  onConfirm: (product: Product, selection: ModifiedOrderSelection) => void;
  onReportWaste?: (reason: string, quantity: number, note?: string) => void;
}) {
  const optionGroups = useMemo(() => product.optionGroups ?? [], [product.optionGroups]);
  const [qty, setQty] = useState(() => Math.max(1, initialSelection?.quantity ?? 1));
  const [wasteOpen, setWasteOpen] = useState(false);
  const [wasteQty, setWasteQty] = useState(1);
  const [wasteReason, setWasteReason] = useState(() =>
    product.station === 'cocina' ? 'Quemado / dañado' : 'Botella partida',
  );
  const [wasteNote, setWasteNote] = useState('');
  const [removed, setRemoved] = useState<string[]>(() => initialSelection?.removed ?? []);
  const [selectedExtraIds, setSelectedExtraIds] = useState<string[]>(() =>
    (initialSelection?.extras ?? []).map((e) => e.id),
  );
  const [groupCounts, setGroupCounts] = useState<Record<string, Record<string, number>>>(() =>
    buildInitialGroupCounts(product.optionGroups ?? [], initialSelection?.selectedOptions),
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

  const selectedOptions = useMemo<SelectedProductOption[]>(() => {
    const list: SelectedProductOption[] = [];
    for (const g of optionGroups) {
      const counts = groupCounts[g.id] ?? {};
      for (const c of g.choices) {
        const q = Math.max(0, Math.floor(counts[c.id] ?? 0));
        if (q <= 0) continue;
        list.push({
          groupId: g.id,
          groupLabel: g.label,
          choiceId: c.id,
          label: c.label,
          qty: q,
          ...(c.stockId ? { stockId: c.stockId } : {}),
          ...(c.productId ? { productId: c.productId } : {}),
          ...(c.qtyPerUnit !== undefined ? { qtyPerUnit: c.qtyPerUnit } : {}),
          ...(c.priceDeltaUsd !== undefined ? { priceDeltaUsd: c.priceDeltaUsd } : {}),
        });
      }
    }
    return list;
  }, [optionGroups, groupCounts]);

  const missingGroups = useMemo(
    () =>
      optionGroups.filter((g) => !isOptionGroupSatisfied(g, groupCounts[g.id] ?? {})),
    [optionGroups, groupCounts],
  );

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
    const optionsDelta = computeOptionPriceDeltaUsd(selectedOptions);
    return round2(product.precioUsd + extrasSum + optionsDelta);
  }, [product.precioUsd, selectedExtras, selectedOptions]);

  const totalUsd = round2(unitUsd * qty);
  const totalBs = usdToBs(totalUsd, bcvRate);

  const setSingleChoice = (groupId: string, choiceId: string) => {
    setGroupCounts((prev) => ({ ...prev, [groupId]: { [choiceId]: 1 } }));
  };

  const fillGroupWithChoice = (group: ProductOptionGroup, choiceId: string) => {
    setGroupCounts((prev) => ({
      ...prev,
      [group.id]: { [choiceId]: Math.max(1, Math.floor(group.requiredCount)) },
    }));
  };

  const adjustGroupChoice = (group: ProductOptionGroup, choiceId: string, delta: number) => {
    const required = Math.max(1, Math.floor(group.requiredCount));
    setGroupCounts((prev) => {
      const current = prev[group.id] ?? {};
      const currentSum = group.choices.reduce(
        (s, c) => s + Math.max(0, Math.floor(current[c.id] ?? 0)),
        0,
      );
      const curVal = Math.max(0, Math.floor(current[choiceId] ?? 0));
      const maxForChoice = group.allowRepeat ? curVal + Math.max(0, required - currentSum) : 1;
      const nextVal = Math.max(0, Math.min(maxForChoice, curVal + delta));
      return {
        ...prev,
        [group.id]: { ...current, [choiceId]: nextVal },
      };
    });
  };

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
          {product.description && (
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 3 }}>
              {product.description}
            </div>
          )}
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

      {/* DIY Option Groups (Pan, Proteínas, Sabores de Tequeños, etc.) */}
      {optionGroups.map((group) => {
        const counts = groupCounts[group.id] ?? {};
        const required = Math.max(1, Math.floor(group.requiredCount));
        const selectedSum = group.choices.reduce(
          (s, c) => s + Math.max(0, Math.floor(counts[c.id] ?? 0)),
          0,
        );
        const satisfied = selectedSum === required;

        if (required === 1) {
          return (
            <div key={group.id} className="field-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="field-label" style={{ marginBottom: 0 }}>
                  {group.label}
                </span>
                <span className={`status-pill ${satisfied ? 'ok' : 'debt'}`}>
                  {satisfied ? 'Listo' : 'Elige 1'}
                </span>
              </div>
              <div className="payment-wrap-chips">
                {group.choices.map((choice) => {
                  const active = (counts[choice.id] ?? 0) > 0;
                  const available = isOptionChoiceAvailable(choice, products, stockItems);
                  const deltaLabel =
                    choice.priceDeltaUsd && choice.priceDeltaUsd > 0
                      ? ` (+${formatUsd(choice.priceDeltaUsd)})`
                      : '';
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      disabled={!available && !active}
                      className={`filter-chip ${active ? 'active' : ''}`}
                      onClick={() => {
                        if (available) setSingleChoice(group.id, choice.id);
                      }}
                    >
                      {choice.label}
                      {deltaLabel}
                      {!available ? ' (OFF)' : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        }

        return (
          <div key={group.id} className="field-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="field-label" style={{ marginBottom: 0 }}>
                {group.label}
              </span>
              <span className={`status-pill tabular ${satisfied ? 'ok' : 'debt'}`}>
                {selectedSum} / {required}
              </span>
            </div>

            {group.allowRepeat && (
              <div className="payment-wrap-chips" style={{ marginBottom: 4 }}>
                {group.choices.map((choice) => {
                  const available = isOptionChoiceAvailable(choice, products, stockItems);
                  return (
                    <button
                      key={`all_${choice.id}`}
                      type="button"
                      disabled={!available}
                      className="btn btn-xs btn-ghost"
                      onClick={() => fillGroupWithChoice(group, choice.id)}
                    >
                      Todos {choice.label}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="form-stack" style={{ gap: 6 }}>
              {group.choices.map((choice) => {
                const cQty = Math.max(0, Math.floor(counts[choice.id] ?? 0));
                const available = isOptionChoiceAvailable(choice, products, stockItems);
                return (
                  <div
                    key={choice.id}
                    className="card-elevated"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '8px 10px',
                      opacity: available ? 1 : 0.5,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: '0.88rem' }}>{choice.label}</strong>
                      {choice.priceDeltaUsd && choice.priceDeltaUsd > 0 ? (
                        <span style={{ marginLeft: 6, fontSize: '0.76rem', color: 'var(--accent-strong)' }}>
                          +{formatUsd(choice.priceDeltaUsd)}
                        </span>
                      ) : null}
                      {!available && (
                        <span className="status-pill out" style={{ marginLeft: 6 }}>
                          OFF
                        </span>
                      )}
                    </div>
                    <div className="qty-stepper">
                      <button
                        type="button"
                        className="qty-btn"
                        disabled={cQty === 0}
                        onClick={() => adjustGroupChoice(group, choice.id, -1)}
                        aria-label={`Restar 1 ${choice.label}`}
                      >
                        −
                      </button>
                      <span className="qty-value tabular">{cQty}</span>
                      <button
                        type="button"
                        className="qty-btn plus"
                        disabled={!available || selectedSum >= required}
                        onClick={() => adjustGroupChoice(group, choice.id, 1)}
                        aria-label={`Sumar 1 ${choice.label}`}
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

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
                  className={`filter-chip ${active ? 'active' : ''}`}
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
              ? 'Ej. Término medio, salsa aparte…'
              : 'Ej. Con mucho hielo, sin limón…'
          }
          maxLength={90}
        />
      </div>

      {onReportWaste && (
        <div className="card-elevated form-stack" style={{ gap: 8 }}>
          <button
            type="button"
            id="btn-toggle-item-waste"
            className="btn btn-sm btn-danger btn-block"
            onClick={() => setWasteOpen((v) => !v)}
          >
            <IconAlert size={15} />
            <span>{wasteOpen ? 'Ocultar merma / dañado' : 'Merma / dañado'}</span>
          </button>

          {wasteOpen && (
            <div className="form-stack" style={{ gap: 8 }}>
              <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Quita de la cuenta y registra como pérdida sin devolver al stock.
              </p>
              <div className="payment-wrap-chips">
                {ITEM_WASTE_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`filter-chip ${wasteReason === r ? 'active-danger' : ''}`}
                    onClick={() => setWasteReason(r)}
                  >
                    {r}
                  </button>
                ))}
              </div>
              {Math.max(1, initialSelection?.quantity ?? 1) > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>Cantidad dañada</span>
                  <div className="qty-stepper">
                    <button
                      type="button"
                      className="qty-btn"
                      onClick={() => setWasteQty((n) => Math.max(1, n - 1))}
                    >
                      −
                    </button>
                    <span className="qty-value tabular">{wasteQty}</span>
                    <button
                      type="button"
                      className="qty-btn plus"
                      onClick={() =>
                        setWasteQty((n) =>
                          Math.min(Math.max(1, initialSelection?.quantity ?? 1), n + 1),
                        )
                      }
                    >
                      +
                    </button>
                  </div>
                </div>
              )}
              <input
                type="text"
                className="field-input"
                value={wasteNote}
                onChange={(e) => setWasteNote(e.target.value)}
                placeholder="Detalle opcional…"
                maxLength={90}
              />
              <button
                type="button"
                id="btn-confirm-item-waste"
                className="btn btn-sm btn-danger-solid btn-block"
                onClick={() => {
                  onReportWaste(
                    wasteReason,
                    Math.min(Math.max(1, initialSelection?.quantity ?? 1), wasteQty),
                    wasteNote.trim() || undefined,
                  );
                  onClose();
                }}
              >
                Confirmar merma ({Math.min(Math.max(1, initialSelection?.quantity ?? 1), wasteQty)}×)
              </button>
            </div>
          )}
        </div>
      )}

      <div className="collector-sticky-cta">
        <button
          type="button"
          id="btn-confirm-modifier"
          className="btn btn-lg btn-primary btn-block tabular"
          disabled={missingGroups.length > 0}
          onClick={() => {
            onConfirm(product, {
              quantity: qty,
              removed,
              extras: selectedExtras,
              selectedOptions: selectedOptions.length > 0 ? selectedOptions : undefined,
              mixer: selectedMixer,
              note: note.trim(),
            });
            onClose();
          }}
        >
          <IconCheck size={19} />
          <span>
            {missingGroups.length > 0
              ? `Completa: ${missingGroups[0].label}`
              : `${confirmVerb} · ${formatUsd(totalUsd)}`}
          </span>
        </button>
      </div>
    </div>
  );
}
