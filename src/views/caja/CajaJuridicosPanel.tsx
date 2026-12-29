import { useMemo } from 'react';
import { IconCheck } from '../../components/Icons';
import type { JuridicoPaymentEntry } from '../../data/accounting.ts';
import type { JuridicoCheck } from '../../types.ts';
import { formatDayLabel, formatRate, formatTime } from '../../utils/format.ts';
import { displayBs, displayUsd } from '../../utils/privacy.ts';

export interface JuridicoSummary {
  totalCount: number;
  pendingCount: number;
  pendingUsd: number;
  pendingBs: number;
  checkedCount: number;
  checkedUsd: number;
  checkedBs: number;
}

interface CajaJuridicosPanelProps {
  juridicoEntries: JuridicoPaymentEntry[];
  juridicoSummary: JuridicoSummary;
  juridicoChecks: Record<string, JuridicoCheck>;
  juridicoFilter: 'all' | 'pending' | 'checked';
  onChangeJuridicoFilter: (filter: 'all' | 'pending' | 'checked') => void;
  showJuridicoPending: boolean;
  showJuridicoChecked: boolean;
  onToggleJuridicoCheck?: (entry: JuridicoPaymentEntry, checked: boolean) => void;
  canFetchReceipt: boolean;
  loadingReceiptId: string | null;
  onOpenReceipt: (receiptId: string) => void;
}

export function CajaJuridicosPanel({
  juridicoEntries,
  juridicoSummary,
  juridicoChecks,
  juridicoFilter,
  onChangeJuridicoFilter,
  showJuridicoPending,
  showJuridicoChecked,
  onToggleJuridicoCheck,
  canFetchReceipt,
  loadingReceiptId,
  onOpenReceipt,
}: CajaJuridicosPanelProps) {
  const filteredJuridicoEntries = useMemo(() => {
    if (juridicoFilter === 'pending') {
      return juridicoEntries.filter((e) => !juridicoChecks[e.checkId]?.checked);
    }
    if (juridicoFilter === 'checked') {
      return juridicoEntries.filter((e) => Boolean(juridicoChecks[e.checkId]?.checked));
    }
    return juridicoEntries;
  }, [juridicoEntries, juridicoChecks, juridicoFilter]);

  return (
    <section className="form-stack" id="caja-juridicos-panel" aria-label="Pagos jurídicos por facturar">
      <div
        className="card-elevated tabular"
        style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}
      >
        <div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
            Pendientes por facturar ({juridicoSummary.pendingCount})
          </div>
          <div
            className={!showJuridicoPending ? 'masked-value' : ''}
            style={{ fontSize: '1.15rem', fontWeight: 900, color: 'var(--accent-strong)', marginTop: 2 }}
          >
            {displayBs(juridicoSummary.pendingBs, showJuridicoPending)}
          </div>
          <div
            className={!showJuridicoPending ? 'masked-value' : ''}
            style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 700 }}
          >
            {displayUsd(juridicoSummary.pendingUsd, showJuridicoPending)}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
            Ya facturados ({juridicoSummary.checkedCount})
          </div>
          <div
            className={!showJuridicoChecked ? 'masked-value' : ''}
            style={{ fontSize: '1.15rem', fontWeight: 900, color: 'var(--lagoon-strong)', marginTop: 2 }}
          >
            {displayBs(juridicoSummary.checkedBs, showJuridicoChecked)}
          </div>
          <div
            className={!showJuridicoChecked ? 'masked-value' : ''}
            style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 700 }}
          >
            {displayUsd(juridicoSummary.checkedUsd, showJuridicoChecked)}
          </div>
        </div>
      </div>

      <div className="payment-wrap-chips" role="tablist" aria-label="Filtro de pagos jurídicos">
        <button
          type="button"
          id="juridico-filter-all"
          className={`filter-chip tabular ${juridicoFilter === 'all' ? 'active' : ''}`}
          onClick={() => onChangeJuridicoFilter('all')}
        >
          Todos ({juridicoSummary.totalCount})
        </button>
        <button
          type="button"
          id="juridico-filter-pending"
          className={`filter-chip tabular ${juridicoFilter === 'pending' ? 'active' : ''}`}
          onClick={() => onChangeJuridicoFilter('pending')}
        >
          Pendientes ({juridicoSummary.pendingCount})
        </button>
        <button
          type="button"
          id="juridico-filter-checked"
          className={`filter-chip tabular ${juridicoFilter === 'checked' ? 'active' : ''}`}
          onClick={() => onChangeJuridicoFilter('checked')}
        >
          Facturados ({juridicoSummary.checkedCount})
        </button>
      </div>

      {filteredJuridicoEntries.length === 0 ? (
        <div className="empty-state">
          <h4 className="empty-state-title">
            {juridicoEntries.length === 0
              ? 'Sin pagos jurídicos en este periodo'
              : juridicoFilter === 'pending'
                ? 'Todo verificado y facturado'
                : 'Aún no has marcado pagos como facturados'}
          </h4>
        </div>
      ) : (
        <div className="order-lines" id="caja-juridicos-list">
          {filteredJuridicoEntries.map((entry) => {
            const checkRecord = juridicoChecks[entry.checkId];
            const isChecked = Boolean(checkRecord?.checked);
            return (
              <article
                key={entry.checkId}
                id={`juridico-item-${entry.checkId}`}
                className="closed-card"
                style={{
                  padding: '12px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 12,
                  opacity: isChecked ? 0.88 : 1,
                  borderColor: isChecked ? 'var(--lagoon-border, var(--border-default))' : undefined,
                }}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isChecked}
                  aria-label={`Marcar ${entry.tabName} como ${isChecked ? 'pendiente' : 'facturado'}`}
                  id={`juridico-check-${entry.checkId}`}
                  onClick={() => onToggleJuridicoCheck?.(entry, !isChecked)}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 8,
                    border: isChecked ? '2px solid var(--lagoon-strong)' : '2px solid var(--border-default)',
                    background: isChecked ? 'var(--lagoon-strong)' : 'transparent',
                    color: '#fff',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    marginTop: 2,
                    cursor: 'pointer',
                  }}
                >
                  {isChecked && <IconCheck size={17} />}
                </button>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong
                          style={{
                            fontSize: '0.95rem',
                            textDecoration: isChecked ? 'line-through' : 'none',
                          }}
                        >
                          {entry.tabName}
                        </strong>
                        {entry.kind === 'detallado' && (
                          <span className="status-pill neutral">Detallado</span>
                        )}
                        {entry.isMixed && (
                          <span className="status-pill neutral">Mixto</span>
                        )}
                        <span className={`status-pill ${isChecked ? 'ok' : 'debt'}`}>
                          {isChecked ? 'Facturado' : 'Pendiente'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                        <strong>{entry.channelLabel}</strong>
                        {entry.reference ? ` · Ref. ${entry.reference}` : ''}
                      </div>
                      <div className="tabular" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 2 }}>
                        {formatDayLabel(entry.dayKey)} · {formatTime(entry.closedAt)} · BCV Bs {formatRate(entry.bcvRateSnapshot)}
                      </div>
                    </div>

                    <div className="tabular" style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div
                        className={!(isChecked ? showJuridicoChecked : showJuridicoPending) ? 'masked-value' : ''}
                        style={{ fontSize: '0.98rem', fontWeight: 900, color: 'var(--lagoon-strong)' }}
                      >
                        {displayBs(entry.amountBs, isChecked ? showJuridicoChecked : showJuridicoPending)}
                      </div>
                      <div
                        className={!(isChecked ? showJuridicoChecked : showJuridicoPending) ? 'masked-value' : ''}
                        style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)' }}
                      >
                        {displayUsd(entry.amountUsd, isChecked ? showJuridicoChecked : showJuridicoPending)}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                    {isChecked && checkRecord ? (
                      <span style={{ fontSize: '0.73rem', color: 'var(--lagoon-strong)', fontWeight: 600 }}>
                        Marcado por {checkRecord.checkedByName} · {formatTime(checkRecord.checkedAt)}
                      </span>
                    ) : (
                      <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                        Toca la casilla al pasarlo por el sistema
                      </span>
                    )}
                    {entry.receiptId && canFetchReceipt && (
                      <button
                        type="button"
                        className="btn btn-xs btn-lagoon"
                        disabled={loadingReceiptId === entry.receiptId}
                        onClick={() => onOpenReceipt(entry.receiptId!)}
                      >
                        {loadingReceiptId === entry.receiptId ? 'Cargando…' : 'Ver capture'}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
