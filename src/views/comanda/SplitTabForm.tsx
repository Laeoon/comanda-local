import { useMemo, useState } from 'react';
import type { OpenTab } from '../../types.ts';
import { formatBs, formatUsd, round2, usdToBs } from '../../utils/format.ts';

export interface SplitLineInfo {
  lineKey: string;
  productId: string;
  nombre: string;
  cantidad: number;
  unitUsd: number;
  removed?: string[];
  extras?: Array<{ label: string }>;
  mixerLabel?: string;
  note?: string;
}

interface SplitTabFormProps {
  lines: ReadonlyArray<SplitLineInfo>;
  otherTabs: OpenTab[];
  bcvRate: number;
  preselectLineKey?: string;
  onCancel: () => void;
  onConfirmSplit: (
    moves: ReadonlyArray<{ lineKey: string; quantity: number }>,
    target: { kind: 'existing'; tabId: string } | { kind: 'new'; name: string },
  ) => void;
}

export function SplitTabForm({
  lines,
  otherTabs,
  bcvRate,
  preselectLineKey,
  onCancel,
  onConfirmSplit,
}: SplitTabFormProps) {
  const [selectedMap, setSelectedMap] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    if (preselectLineKey) {
      const found = lines.find((l) => l.lineKey === preselectLineKey);
      if (found && found.cantidad > 0) {
        initial[found.lineKey] = 1;
      }
    }
    return initial;
  });

  const [destChoice, setDestChoice] = useState<string>(otherTabs[0]?.id ?? '__new__');
  const [newSplitName, setNewSplitName] = useState('Cuenta separada');

  const setItemMoveQty = (lineKey: string, maxQty: number, next: number) => {
    const clamped = Math.max(0, Math.min(maxQty, next));
    setSelectedMap((prev) => ({ ...prev, [lineKey]: clamped }));
  };

  const summary = useMemo(() => {
    let units = 0;
    let usd = 0;
    const moves: Array<{ lineKey: string; quantity: number }> = [];
    for (const line of lines) {
      const q = selectedMap[line.lineKey] ?? 0;
      if (q > 0) {
        units += q;
        usd = round2(usd + round2(line.unitUsd * q));
        moves.push({ lineKey: line.lineKey, quantity: q });
      }
    }
    return { units, usd, bs: usdToBs(usd, bcvRate), moves };
  }, [lines, selectedMap, bcvRate]);

  return (
    <div className="form-stack">
      <div className="field-group">
        <span className="field-label">Elige qué productos y cantidades mover</span>
        <div className="order-lines" style={{ gap: 7 }}>
          {lines.map((line) => {
            const qty = selectedMap[line.lineKey] ?? 0;
            const modParts = [
              line.mixerLabel ? `Con ${line.mixerLabel}` : '',
              line.removed && line.removed.length > 0 ? `Sin ${line.removed.join(', ')}` : '',
              line.extras && line.extras.length > 0
                ? `+ ${line.extras.map((e) => e.label).join(', ')}`
                : '',
              line.note ? line.note : '',
            ].filter(Boolean);
            return (
              <div
                key={line.lineKey}
                id={`split-row-${line.lineKey}`}
                className={`split-item-row ${qty > 0 ? 'selected' : ''}`}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: '0.9rem', fontWeight: 700 }}>{line.nombre}</div>
                  {modParts.length > 0 && (
                    <div style={{ fontSize: '0.73rem', color: 'var(--accent-strong)', marginTop: 1 }}>
                      {modParts.join(' · ')}
                    </div>
                  )}
                  <div className="tabular" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    En cuenta: {line.cantidad} · {formatUsd(line.unitUsd)} c/u
                  </div>
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <div className="qty-stepper">
                    <button
                      type="button"
                      id={`split-minus-${line.lineKey}`}
                      className="qty-btn"
                      style={{ width: 34, height: 34 }}
                      onClick={() => setItemMoveQty(line.lineKey, line.cantidad, qty - 1)}
                      aria-label={`Restar ${line.nombre} a mover`}
                    >
                      −
                    </button>
                    <span className="qty-value tabular" id={`split-val-${line.lineKey}`}>
                      {qty}
                    </span>
                    <button
                      type="button"
                      id={`split-plus-${line.lineKey}`}
                      className="qty-btn plus"
                      style={{ width: 34, height: 34 }}
                      onClick={() => setItemMoveQty(line.lineKey, line.cantidad, qty + 1)}
                      aria-label={`Sumar ${line.nombre} a mover`}
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    id={`split-all-${line.lineKey}`}
                    className="btn btn-xs btn-ghost"
                    onClick={() =>
                      setItemMoveQty(
                        line.lineKey,
                        line.cantidad,
                        qty === line.cantidad ? 0 : line.cantidad,
                      )
                    }
                  >
                    {qty === line.cantidad ? '0' : 'Todo'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live summary of items being moved */}
      <div className="card-elevated tabular" id="split-summary-box">
        <div className="kv-row" style={{ paddingTop: 0 }}>
          <span className="kv-label">Seleccionado ({summary.units} uds)</span>
          <span className="kv-value">
            {formatUsd(summary.usd)} · {formatBs(summary.bs)}
          </span>
        </div>
      </div>

      {/* Destination */}
      <div className="field-group">
        <span className="field-label">Mover a</span>
        <div className="payment-wrap-chips">
          {otherTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              id={`split-dest-${t.id}`}
              className={`filter-chip ${destChoice === t.id ? 'active' : ''}`}
              onClick={() => setDestChoice(t.id)}
            >
              {t.nombre}
            </button>
          ))}
          <button
            type="button"
            id="split-dest-new"
            className={`filter-chip ${destChoice === '__new__' ? 'active' : ''}`}
            onClick={() => setDestChoice('__new__')}
          >
            + Nueva cuenta
          </button>
        </div>
      </div>

      {destChoice === '__new__' && (
        <div className="field-group">
          <label className="field-label" htmlFor="split-new-name">
            Nombre de la nueva cuenta
          </label>
          <input
            id="split-new-name"
            type="text"
            className="field-input"
            value={newSplitName}
            onChange={(e) => setNewSplitName(e.target.value)}
            maxLength={32}
          />
        </div>
      )}

      <div className="collector-sticky-cta">
        <div className="form-row-2">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancelar
          </button>
          <button
            type="button"
            id="btn-confirm-split"
            className="btn btn-primary"
            disabled={summary.units === 0 || (destChoice === '__new__' && !newSplitName.trim())}
            onClick={() =>
              onConfirmSplit(
                summary.moves,
                destChoice === '__new__'
                  ? { kind: 'new', name: newSplitName.trim() }
                  : { kind: 'existing', tabId: destChoice },
              )
            }
          >
            Mover {summary.units} uds
          </button>
        </div>
      </div>
    </div>
  );
}
