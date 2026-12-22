import { useState } from 'react';
import { BottomSheet } from './BottomSheet';
import { formatBs, formatShortDate, parseDecimalInput, round2 } from '../utils/format';

interface BcvRateSheetProps {
  open: boolean;
  currentRate: number;
  updatedAt: string;
  onClose: () => void;
  onSaveRate: (newRate: number) => void;
}

export function BcvRateSheet({
  open,
  currentRate,
  updatedAt,
  onClose,
  onSaveRate,
}: BcvRateSheetProps) {
  return (
    <BottomSheet open={open} title="Tasa BCV" onClose={onClose} id="bcv-rate-sheet">
      {open && (
        <BcvRateForm
          key={`${currentRate}-${updatedAt}`}
          currentRate={currentRate}
          updatedAt={updatedAt}
          onClose={onClose}
          onSaveRate={onSaveRate}
        />
      )}
    </BottomSheet>
  );
}

function BcvRateForm({
  currentRate,
  updatedAt,
  onClose,
  onSaveRate,
}: Omit<BcvRateSheetProps, 'open'>) {
  const [rawRate, setRawRate] = useState(() => currentRate.toFixed(2));
  const [error, setError] = useState('');

  const parsed = parseDecimalInput(rawRate);
  const previewValid = Number.isFinite(parsed) && parsed > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!previewValid) {
      setError('Ingresa una tasa mayor a 0.');
      return;
    }
    onSaveRate(round2(parsed));
    onClose();
  };

  return (
    <form className="form-stack" onSubmit={handleSubmit}>
      <div className="field-group">
        <label className="field-label" htmlFor="bcv-quick-input">
          Bs por 1 USD
        </label>
        <input
          id="bcv-quick-input"
          type="text"
          inputMode="decimal"
          className="field-input tabular"
          value={rawRate}
          onChange={(e) => {
            setRawRate(e.target.value);
            setError('');
          }}
          placeholder="52.40"
          autoFocus
        />
        <span className="field-hint">Actualizada: {formatShortDate(updatedAt)}</span>
        {error && <span className="field-error">{error}</span>}
      </div>

      {previewValid && (
        <div className="card-elevated">
          <div className="kv-row" style={{ paddingTop: 0 }}>
            <span className="kv-label">$1.00</span>
            <span className="kv-value tabular">{formatBs(parsed)}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">$10.00</span>
            <span className="kv-value tabular">{formatBs(parsed * 10)}</span>
          </div>
        </div>
      )}

      <div className="form-row-2">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" id="bcv-quick-save" className="btn btn-primary">
          Guardar
        </button>
      </div>
    </form>
  );
}
