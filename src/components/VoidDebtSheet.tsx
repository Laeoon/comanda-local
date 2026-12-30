import { useState } from 'react';
import type { ClosedTab } from '../types.ts';
import { DEFAULT_VOID_DEBT_REASONS } from '../types.ts';
import { formatBs, formatDayLabel, formatTime, formatUsd } from '../utils/format.ts';
import { BottomSheet } from './BottomSheet';
import { IconAlert, IconTrash } from './Icons';

interface VoidDebtSheetProps {
  tab: ClosedTab | null;
  reasonPresets?: readonly string[];
  busy?: boolean;
  onClose: () => void;
  onConfirmVoid: (tabId: string, reason: string, note: string) => Promise<boolean> | boolean | void;
}

const OTHER_REASON_KEY = '__other__';

export function VoidDebtSheet({
  tab,
  reasonPresets = DEFAULT_VOID_DEBT_REASONS,
  busy = false,
  onClose,
  onConfirmVoid,
}: VoidDebtSheetProps) {
  const [selectedChip, setSelectedChip] = useState<string>(reasonPresets[0] ?? 'Cobrada por gerencia');
  const [customReason, setCustomReason] = useState('');
  const [note, setNote] = useState('');

  const effectiveReason =
    selectedChip === OTHER_REASON_KEY ? customReason.trim() : selectedChip.trim();

  const handleClose = () => {
    if (busy) return;
    setSelectedChip(reasonPresets[0] ?? 'Cobrada por gerencia');
    setCustomReason('');
    setNote('');
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tab || !effectiveReason || busy) return;
    const ok = await onConfirmVoid(tab.id, effectiveReason, note.trim());
    if (ok !== false) {
      setSelectedChip(reasonPresets[0] ?? 'Cobrada por gerencia');
      setCustomReason('');
      setNote('');
      onClose();
    }
  };

  return (
    <BottomSheet
      open={Boolean(tab)}
      title={tab ? `Anular deuda · ${tab.nombre}` : 'Anular deuda'}
      onClose={handleClose}
      id="void-debt-sheet"
    >
      {tab && (
        <form className="form-stack" onSubmit={handleSubmit}>
          <div className="checkout-summary">
            <div className="checkout-label">Monto a dar de baja</div>
            <div className="checkout-usd tabular">{formatUsd(tab.totalUsd)}</div>
            <div className="checkout-bs tabular">
              {formatBs(tab.totalBs)} · {formatDayLabel(tab.dayKey)} · {formatTime(tab.closedAt)}
            </div>
            {tab.debtNote && (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                Nota original: {tab.debtNote}
              </div>
            )}
          </div>

          <div className="card-elevated" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <IconAlert size={17} style={{ color: 'var(--accent-strong)', flexShrink: 0, marginTop: 2 }} />
            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
              Esta deuda se anula <strong>sin sumar a Fondo Caja ni al Cierre</strong>. Quedará
              guardada como <strong>Anulada</strong> en el historial y en la auditoría.
            </span>
          </div>

          <div className="field-group">
            <span className="field-label">Motivo de anulación</span>
            <div className="payment-wrap-chips" role="radiogroup" aria-label="Motivo de anulación">
              {reasonPresets.map((preset) => {
                const active = selectedChip === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`filter-chip ${active ? 'active' : ''}`}
                    onClick={() => setSelectedChip(preset)}
                  >
                    {preset}
                  </button>
                );
              })}
              <button
                type="button"
                role="radio"
                aria-checked={selectedChip === OTHER_REASON_KEY}
                className={`filter-chip ${selectedChip === OTHER_REASON_KEY ? 'active' : ''}`}
                onClick={() => setSelectedChip(OTHER_REASON_KEY)}
              >
                Otro motivo
              </button>
            </div>
          </div>

          {selectedChip === OTHER_REASON_KEY && (
            <div className="field-group">
              <label className="field-label" htmlFor="void-custom-reason-input">
                Especifica el motivo
              </label>
              <input
                id="void-custom-reason-input"
                type="text"
                className="field-input"
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="Ej. Pago directo al dueño"
                maxLength={120}
                required
              />
            </div>
          )}

          <div className="field-group">
            <label className="field-label" htmlFor="void-note-input">
              Nota adicional (opcional)
            </label>
            <input
              id="void-note-input"
              type="text"
              className="field-input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ej. Confirmado por WhatsApp"
              maxLength={240}
            />
          </div>

          <div className="form-row-2">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={handleClose}
            >
              Cancelar
            </button>
            <button
              type="submit"
              id="btn-confirm-void-debt"
              className="btn btn-danger"
              disabled={!effectiveReason || busy}
            >
              <IconTrash size={16} />
              <span>{busy ? 'Anulando…' : 'Confirmar anulación'}</span>
            </button>
          </div>
        </form>
      )}
    </BottomSheet>
  );
}
