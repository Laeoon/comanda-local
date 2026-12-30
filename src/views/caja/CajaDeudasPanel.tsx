import { useMemo } from 'react';
import { IconCheck, IconCopy, IconTrash } from '../../components/Icons';
import { SearchInput } from '../../components/SearchInput';
import { formatWhatsAppTabText } from '../../data/accounting.ts';
import type { ClosedTab } from '../../types.ts';
import { copyPlainText } from '../../utils/clipboard.ts';
import {
  formatDayLabel,
  formatRate,
  formatTime,
  normalizeText,
  round2,
} from '../../utils/format.ts';
import { displayBs, displayUsd } from '../../utils/privacy.ts';

interface CajaDeudasPanelProps {
  allDebtTabs: ClosedTab[];
  debtQuery: string;
  onChangeDebtQuery: (query: string) => void;
  showDebt: boolean;
  businessName: string;
  canVoidDebt?: boolean;
  onSettleDebtTab: (tab: ClosedTab) => void;
  onVoidDebtTab?: (tab: ClosedTab) => void;
  onNotify: (message: string, tone?: 'success' | 'warn' | 'danger' | 'neutral') => void;
}

export function CajaDeudasPanel({
  allDebtTabs,
  debtQuery,
  onChangeDebtQuery,
  showDebt,
  businessName,
  canVoidDebt = false,
  onSettleDebtTab,
  onVoidDebtTab,
  onNotify,
}: CajaDeudasPanelProps) {
  const allDebtTotals = useMemo(() => {
    let usd = 0;
    let bs = 0;
    for (const d of allDebtTabs) {
      usd = round2(usd + d.totalUsd);
      bs = round2(bs + d.totalBs);
    }
    return { usd, bs };
  }, [allDebtTabs]);

  const filteredDebtTabs = useMemo(() => {
    const q = normalizeText(debtQuery);
    if (!q) return allDebtTabs;
    return allDebtTabs.filter((d) => {
      if (normalizeText(d.nombre).includes(q)) return true;
      if (d.debtNote && normalizeText(d.debtNote).includes(q)) return true;
      return d.items.some((i) => normalizeText(i.nombre).includes(q));
    });
  }, [allDebtTabs, debtQuery]);

  return (
    <section className="form-stack" id="caja-deudas-panel" aria-label="Deudas pendientes">
      <div
        className="card-elevated tabular"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
      >
        <div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
            Deudas pendientes ({allDebtTabs.length})
          </div>
          <div
            className={!showDebt ? 'masked-value' : ''}
            style={{ fontSize: '1.2rem', fontWeight: 900, color: 'var(--accent-strong)', marginTop: 2 }}
          >
            {displayUsd(allDebtTotals.usd, showDebt)}
          </div>
          <div
            className={!showDebt ? 'masked-value' : ''}
            style={{ fontSize: '0.8rem', color: 'var(--lagoon-strong)', fontWeight: 700 }}
          >
            {displayBs(allDebtTotals.bs, showDebt)}
          </div>
        </div>
        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', maxWidth: 230 }}>
          Todas las deudas pendientes hasta liquidar (de todos los turnos).
        </div>
      </div>

      {allDebtTabs.length > 0 && (
        <SearchInput
          id="caja-deudas-search"
          value={debtQuery}
          onChange={onChangeDebtQuery}
          placeholder="Buscar deuda por cliente, nota o producto..."
        />
      )}

      {allDebtTabs.length === 0 ? (
        <div className="empty-state">
          <h4 className="empty-state-title">Sin deudas pendientes</h4>
        </div>
      ) : filteredDebtTabs.length === 0 ? (
        <div className="empty-state">
          <h4 className="empty-state-title">Sin deudas con esa búsqueda</h4>
        </div>
      ) : (
        <div className="order-lines" id="caja-debts-list">
          {filteredDebtTabs.map((debt) => (
            <article key={debt.id} className="debt-card" id={`debt-card-${debt.id}`}>
              <div className="debt-card-top">
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.96rem' }}>{debt.nombre}</strong>
                    <span className="status-pill debt">Deuda</span>
                  </div>
                  <div
                    className="tabular"
                    style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 3 }}
                  >
                    {formatDayLabel(debt.dayKey)} · {formatTime(debt.closedAt)} · BCV Bs{' '}
                    {formatRate(debt.bcvRateSnapshot)}
                  </div>
                  {debt.debtNote && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                      {debt.debtNote}
                    </div>
                  )}
                </div>
                <div className="tabular" style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div
                    className={!showDebt ? 'masked-value' : ''}
                    style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--accent-strong)' }}
                  >
                    {displayUsd(debt.totalUsd, showDebt)}
                  </div>
                  <div
                    className={!showDebt ? 'masked-value' : ''}
                    style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--lagoon-strong)' }}
                  >
                    {displayBs(debt.totalBs, showDebt)}
                  </div>
                </div>
              </div>

              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {debt.items.map((i) => `${i.cantidad}× ${i.nombre}`).join(' · ')}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  id={`btn-settle-debt-${debt.id}`}
                  className="btn btn-sm btn-primary"
                  style={{ flex: 1, minWidth: 160 }}
                  onClick={() => onSettleDebtTab(debt)}
                >
                  <IconCheck size={17} />
                  <span>Cobrar / Liquidar deuda</span>
                </button>
                {canVoidDebt && onVoidDebtTab && (
                  <button
                    type="button"
                    id={`btn-void-debt-${debt.id}`}
                    className="btn btn-sm btn-ghost"
                    style={{ color: 'var(--danger-text)', padding: '0 10px', flexShrink: 0 }}
                    onClick={() => onVoidDebtTab(debt)}
                    aria-label={`Anular deuda de ${debt.nombre}`}
                    title="Dar de baja sin impacto en Caja"
                  >
                    <IconTrash size={15} />
                    <span>Anular</span>
                  </button>
                )}
                <button
                  type="button"
                  id={`btn-copy-debt-${debt.id}`}
                  className="btn btn-sm btn-secondary"
                  style={{ padding: '0 12px', flexShrink: 0 }}
                  onClick={async () => {
                    const text = formatWhatsAppTabText({
                      businessName,
                      tabName: debt.nombre,
                      items: debt.items.map((i) => ({
                        nombre: i.nombre,
                        cantidad: i.cantidad,
                        subtotalUsd: i.subtotalUsd,
                      })),
                      totalUsd: debt.totalUsd,
                      totalBs: debt.totalBs,
                      bcvRate: debt.bcvRateSnapshot,
                      isDebt: true,
                      debtNote: debt.debtNote,
                    });
                    const ok = await copyPlainText(text);
                    onNotify(
                      ok ? 'Deuda copiada para WhatsApp.' : 'No se pudo copiar.',
                      ok ? 'success' : 'warn',
                    );
                  }}
                  aria-label={`Copiar deuda de ${debt.nombre}`}
                  title="Copiar para WhatsApp"
                >
                  <IconCopy size={15} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
