import { useMemo } from 'react';
import {
  IconChevronDown,
  IconCopy,
  IconEdit,
  IconInfo,
  IconTrash,
} from '../../components/Icons';
import { SearchInput } from '../../components/SearchInput';
import {
  computeShiftInsights,
  formatWhatsAppInsightsText,
} from '../../data/accounting.ts';
import type { ClosedTab, PaymentChannelConfig } from '../../types.ts';
import { copyPlainText } from '../../utils/clipboard.ts';
import {
  formatBs,
  formatDayLabel,
  formatRate,
  formatTime,
  formatUsd,
  getChannelLabel,
  normalizeText,
} from '../../utils/format.ts';
import {
  displayBs,
  displayUsd,
  type AmountVisibilityMode,
} from '../../utils/privacy.ts';

export type CajaHistoryFilter = 'all' | 'paid' | 'debt' | 'voided' | 'detailed' | 'mixed';

interface CajaTicketsPanelProps {
  businessName: string;
  selectedPeriod: 'current' | 'all' | string;
  selectedPeriodLabel: string;
  visibleTabs: ClosedTab[];
  paymentChannels: PaymentChannelConfig[];
  amountVisibility: AmountVisibilityMode;
  showTicketHeader: boolean;
  canClearCaja: boolean;
  canEditClosedPayment: boolean;
  hasUpdateClosedTabPayments: boolean;
  canFetchReceipt: boolean;
  loadingReceiptId: string | null;
  historyQuery: string;
  onChangeHistoryQuery: (query: string) => void;
  historyFilter: CajaHistoryFilter;
  onChangeHistoryFilter: (filter: CajaHistoryFilter) => void;
  expandedId: string | null;
  onChangeExpandedId: (id: string | null) => void;
  onOpenClearSheet: () => void;
  onOpenReceipt: (receiptId: string) => void;
  onEditPaymentTab: (tab: ClosedTab) => void;
  onNotify: (message: string, tone?: 'success' | 'warn' | 'danger' | 'neutral') => void;
}

export function CajaTicketsPanel({
  businessName,
  selectedPeriod,
  selectedPeriodLabel,
  visibleTabs,
  paymentChannels,
  amountVisibility,
  showTicketHeader,
  canClearCaja,
  canEditClosedPayment,
  hasUpdateClosedTabPayments,
  canFetchReceipt,
  loadingReceiptId,
  historyQuery,
  onChangeHistoryQuery,
  historyFilter,
  onChangeHistoryFilter,
  expandedId,
  onChangeExpandedId,
  onOpenClearSheet,
  onOpenReceipt,
  onEditPaymentTab,
  onNotify,
}: CajaTicketsPanelProps) {
  const insights = useMemo(() => computeShiftInsights(visibleTabs), [visibleTabs]);
  const hasVoidedTabs = useMemo(
    () => visibleTabs.some((t) => t.status === 'voided'),
    [visibleTabs],
  );

  const filteredHistoryTabs = useMemo(() => {
    const q = normalizeText(historyQuery);
    return visibleTabs.filter((tab) => {
      if (historyFilter === 'paid' && tab.status !== 'paid') return false;
      if (historyFilter === 'debt' && tab.status !== 'debt') return false;
      if (historyFilter === 'voided' && tab.status !== 'voided') return false;
      if (historyFilter === 'detailed' && tab.kind !== 'detallado') return false;
      if (historyFilter === 'mixed' && !(tab.status === 'paid' && tab.payments.length > 1)) return false;
      if (!q) return true;
      const inName = normalizeText(tab.nombre).includes(q);
      const inDebtNote = tab.debtNote ? normalizeText(tab.debtNote).includes(q) : false;
      const inVoid =
        (tab.voidReason && normalizeText(tab.voidReason).includes(q)) ||
        (tab.voidNote && normalizeText(tab.voidNote).includes(q));
      const inPayments = tab.payments.some(
        (p) =>
          (p.reference && normalizeText(p.reference).includes(q)) ||
          normalizeText(p.labelSnapshot ?? getChannelLabel(p.channelId, paymentChannels)).includes(q),
      );
      return inName || inDebtNote || inVoid || inPayments;
    });
  }, [visibleTabs, historyFilter, historyQuery, paymentChannels]);

  return (
    <div className="caja-right-col">
      {/* Shift Metrics & Top 5 Products — STRICTLY visible ONLY in Completa mode */}
      {amountVisibility === 'full' && visibleTabs.length > 0 && (
        <section
          className="card shift-insights-card"
          id="caja-shift-insights"
          aria-label="Métricas del turno"
        >
          <div className="section-header" style={{ marginBottom: 10 }}>
            <h3 className="section-title" style={{ fontSize: '0.94rem' }}>
              Métricas del turno
            </h3>
            <button
              type="button"
              id="btn-copy-insights"
              className="btn btn-xs btn-secondary"
              onClick={async () => {
                const ok = await copyPlainText(
                  formatWhatsAppInsightsText({
                    businessName,
                    periodLabel: selectedPeriodLabel,
                    insights,
                  }),
                );
                onNotify(
                  ok ? 'Métricas copiadas para WhatsApp.' : 'No se pudo copiar.',
                  ok ? 'success' : 'warn',
                );
              }}
            >
              <IconCopy size={14} />
              <span>Copiar</span>
            </button>
          </div>

          <div className="insights-kpi-grid tabular">
            <div className="insights-kpi-box">
              <span className="insights-kpi-label">Ticket prom.</span>
              <strong className="insights-kpi-val" style={{ color: 'var(--accent-strong)' }}>
                {formatUsd(insights.avgTicketUsd)}
              </strong>
              <span className="insights-kpi-sub">{formatBs(insights.avgTicketBs)}</span>
            </div>
            <div className="insights-kpi-box">
              <span className="insights-kpi-label">Unidades</span>
              <strong className="insights-kpi-val" style={{ color: 'var(--lagoon-strong)' }}>
                {insights.totalUnits} uds
              </strong>
              <span className="insights-kpi-sub">{insights.totalTickets} cuentas</span>
            </div>
            <div className="insights-kpi-box">
              <span className="insights-kpi-label">Hora pico</span>
              <strong className="insights-kpi-val" style={{ fontSize: '0.84rem' }}>
                {insights.peakHourLabel ?? '—'}
              </strong>
              <span className="insights-kpi-sub">{insights.detailedCount} det.</span>
            </div>
          </div>

          {insights.topProducts.length > 0 && (
            <div className="insights-top-list" aria-label="Top 5 productos">
              <div className="insights-top-title">Top productos</div>
              {insights.topProducts.map((item, idx) => {
                const maxQty = insights.topProducts[0]?.quantity || 1;
                const widthPct = Math.max(8, Math.round((item.quantity / maxQty) * 100));
                return (
                  <div key={item.key} className="insights-top-row tabular">
                    <div className="insights-top-head">
                      <span className="insights-top-name">
                        <span className="insights-rank">{idx + 1}.</span>{' '}
                        <strong>{item.quantity}×</strong> {item.nombre}
                      </span>
                      <span className="insights-top-rev">{formatUsd(item.revenueUsd)}</span>
                    </div>
                    <div className="insights-bar-track" aria-hidden="true">
                      <div className="insights-bar-fill" style={{ width: `${widthPct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Collapsible accounting guide for managers */}
      <details className="guide-details" id="caja-accounting-guide">
        <summary className="guide-summary">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <IconInfo size={16} />
            <span>¿Cómo se calcula este cuadro?</span>
          </span>
          <IconChevronDown size={16} />
        </summary>
        <div className="guide-content">
          <span>
            • <strong>Fondo Caja:</strong> efectivo inicial en gaveta ($ y Bs). No suma a ventas.
          </span>
          <span>
            • <strong>Total Cobrado:</strong> suma de los 9 canales de pago.
          </span>
          <span>
            • <strong>Total Ventas:</strong> Total Cobrado + Deuda.
          </span>
          <span>
            • <strong>Propinas:</strong> se llevan aparte y no suman a ventas.
          </span>
          <span>
            • <strong>Tasa BCV:</strong> cada cuenta conserva la tasa del momento en que cerró.
          </span>
        </div>
      </details>

      {/* Closed Tabs History List */}
      <section aria-label="Cuentas cerradas">
        <div className="section-header" style={{ marginBottom: 8 }}>
          <h3 className="section-title" style={{ fontSize: '0.94rem' }}>
            Cuentas cerradas ({filteredHistoryTabs.length}
            {filteredHistoryTabs.length !== visibleTabs.length ? ` / ${visibleTabs.length}` : ''})
          </h3>
          {canClearCaja && visibleTabs.length > 0 && (
            <button
              type="button"
              id="btn-open-clear-caja"
              className="btn btn-ghost btn-sm"
              onClick={onOpenClearSheet}
              style={{ color: 'var(--danger-text)' }}
            >
              <IconTrash size={15} />
              <span>Limpiar</span>
            </button>
          )}
        </div>

        {visibleTabs.length > 0 && (
          <div className="caja-history-toolbar">
            <SearchInput
              id="caja-history-search"
              value={historyQuery}
              onChange={onChangeHistoryQuery}
              placeholder="Buscar mesa, cliente, canal o ref..."
            />
            <div className="chips-scroll" role="tablist" aria-label="Filtrar cuentas cerradas">
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'paid', label: 'Pagas' },
                  { id: 'debt', label: 'Deuda' },
                  ...(hasVoidedTabs || historyFilter === 'voided'
                    ? [{ id: 'voided' as const, label: 'Anuladas / Interno' }]
                    : []),
                  { id: 'detailed', label: 'Detallado' },
                  { id: 'mixed', label: 'Mixto' },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  role="tab"
                  id={`caja-history-filter-${chip.id}`}
                  aria-selected={historyFilter === chip.id}
                  className={`filter-chip ${historyFilter === chip.id ? 'active' : ''}`}
                  onClick={() => onChangeHistoryFilter(chip.id)}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {visibleTabs.length === 0 ? (
          <div className="empty-state">
            <h4 className="empty-state-title">
              {selectedPeriod === 'all' ? 'Sin historial' : 'Sin cobros en este turno'}
            </h4>
          </div>
        ) : filteredHistoryTabs.length === 0 ? (
          <div className="empty-state">
            <h4 className="empty-state-title">Sin resultados con ese filtro</h4>
          </div>
        ) : (
          <div className="order-lines" id="caja-closed-list">
            {filteredHistoryTabs.map((tab) => {
              const isExpanded = expandedId === tab.id;
              const isVoided = tab.status === 'voided';
              const isInternalVoid = isVoided && tab.kind === 'interno';
              const showCardAmount = showTicketHeader || isExpanded;
              const paymentSummaryLabel =
                isInternalVoid
                  ? 'Cortesía / Interno'
                  : isVoided
                    ? 'Anulada'
                    : tab.status === 'debt'
                      ? 'Deuda'
                      : tab.payments.length > 1
                        ? `Mixto (${tab.payments.length})`
                        : tab.payments[0]
                          ? getChannelLabel(tab.payments[0].channelId, paymentChannels)
                          : 'Cobrado';

              return (
                <article
                  key={tab.id}
                  className="closed-card"
                  id={`closed-tab-${tab.id}`}
                  style={isVoided ? { opacity: 0.78 } : undefined}
                >
                  <button
                    type="button"
                    className="closed-card-trigger"
                    onClick={() => onChangeExpandedId(isExpanded ? null : tab.id)}
                    aria-expanded={isExpanded}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.95rem' }}>{tab.nombre}</strong>
                        {tab.kind === 'detallado' && (
                          <span className="status-pill neutral">Detallado</span>
                        )}
                        <span
                          className={`status-pill ${
                            isInternalVoid
                              ? 'debt'
                              : isVoided
                                ? 'out'
                                : tab.status === 'debt'
                                  ? 'debt'
                                  : 'ok'
                          }`}
                        >
                          {paymentSummaryLabel}
                        </span>
                        {tab.tipUsd > 0 && !isVoided && showCardAmount && (
                          <span className="status-pill neutral tabular">
                            +{formatUsd(tab.tipUsd)} propina
                          </span>
                        )}
                      </div>
                      <div
                        className="tabular"
                        style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 4 }}
                      >
                        {selectedPeriod === 'all' ? `${formatDayLabel(tab.dayKey)} · ` : ''}
                        {formatTime(tab.closedAt)} · BCV Bs {formatRate(tab.bcvRateSnapshot)}
                        {isVoided && tab.voidReason ? ` · ${tab.voidReason}` : ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexShrink: 0 }}>
                      <div
                        className="tabular"
                        style={{
                          textAlign: 'right',
                          textDecoration: isVoided ? 'line-through' : undefined,
                          color: isVoided ? 'var(--text-muted)' : undefined,
                        }}
                      >
                        <div
                          className={!showCardAmount ? 'masked-value' : ''}
                          style={{ fontSize: '0.96rem', fontWeight: 800 }}
                        >
                          {displayUsd(tab.totalUsd, showCardAmount)}
                        </div>
                        <div
                          className={!showCardAmount ? 'masked-value' : ''}
                          style={{
                            fontSize: '0.77rem',
                            color: isVoided ? 'var(--text-muted)' : 'var(--lagoon-strong)',
                            fontWeight: 700,
                          }}
                        >
                          {displayBs(tab.totalBs, showCardAmount)}
                        </div>
                      </div>
                      <IconChevronDown
                        size={17}
                        style={{
                          color: 'var(--text-muted)',
                          transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                          transition: 'transform 0.15s ease',
                        }}
                      />
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="closed-card-body tabular">
                      {tab.items.map((item, idx) => (
                        <div key={`${tab.id}_${item.productId}_${idx}`} className="closed-line">
                          <span style={{ color: 'var(--text-secondary)' }}>
                            <strong style={{ color: 'var(--text-primary)' }}>{item.cantidad}×</strong>{' '}
                            {item.nombre}
                          </span>
                          <span style={{ textAlign: 'right', flexShrink: 0 }}>
                            <strong>{formatUsd(item.subtotalUsd)}</strong>{' '}
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                              ({formatBs(item.subtotalBs)})
                            </span>
                          </span>
                        </div>
                      ))}

                      {isVoided && (
                        <div
                          style={{
                            marginTop: 6,
                            paddingTop: 8,
                            borderTop: '1px dashed var(--border-default)',
                            fontSize: '0.78rem',
                            color: 'var(--text-secondary)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 3,
                          }}
                        >
                          <strong style={{ color: isInternalVoid ? 'var(--warning-text)' : 'var(--danger-text)' }}>
                            {isInternalVoid
                              ? 'Consumo interno / Cortesía · Sin impacto en Fondo Caja ni en Cierre'
                              : 'Deuda anulada · Sin impacto en Fondo Caja ni en Cierre'}
                          </strong>
                          {tab.voidReason && <span>Motivo: {tab.voidReason}</span>}
                          {tab.voidNote && <span>Nota: {tab.voidNote}</span>}
                          {(tab.voidedByName || tab.voidedAt) && (
                            <span style={{ color: 'var(--text-muted)' }}>
                              {tab.voidedByName ? `Por ${tab.voidedByName}` : ''}
                              {tab.voidedByName && tab.voidedAt ? ' · ' : ''}
                              {tab.voidedAt ? formatTime(tab.voidedAt) : ''}
                            </span>
                          )}
                        </div>
                      )}

                      {tab.status === 'paid' && tab.payments.length > 0 && (
                        <div
                          style={{
                            marginTop: 6,
                            paddingTop: 8,
                            borderTop: '1px dashed var(--border-default)',
                            fontSize: '0.78rem',
                            color: 'var(--text-secondary)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
                          }}
                        >
                          <strong style={{ color: 'var(--lagoon-strong)' }}>Pagos:</strong>
                          {tab.payments.map((p, idx) => (
                            <div
                              key={`${tab.id}_pay_${p.channelId}_${idx}`}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 8,
                                flexWrap: 'wrap',
                              }}
                            >
                              <span>
                                {p.labelSnapshot ?? getChannelLabel(p.channelId, paymentChannels)}
                                {p.reference ? ` · Ref. ${p.reference}` : ''}
                              </span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <span>
                                  {formatUsd(p.amountUsd)} · {formatBs(p.amountBs)}
                                </span>
                                {p.receiptId && canFetchReceipt && (
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-lagoon"
                                    disabled={loadingReceiptId === p.receiptId}
                                    onClick={() => onOpenReceipt(p.receiptId!)}
                                  >
                                    {loadingReceiptId === p.receiptId ? 'Cargando…' : 'Ver capture'}
                                  </button>
                                )}
                              </span>
                            </div>
                          ))}
                          {tab.tipUsd > 0 && (
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                gap: 8,
                                color: 'var(--accent-strong)',
                              }}
                            >
                              <span>Propina</span>
                              <span>
                                {formatUsd(tab.tipUsd)} · {formatBs(tab.tipBs)}
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {tab.status === 'paid' &&
                        tab.payments.length > 0 &&
                        canEditClosedPayment &&
                        hasUpdateClosedTabPayments && (
                          <button
                            type="button"
                            id={`btn-edit-payment-${tab.id}`}
                            className="btn btn-sm btn-secondary btn-block"
                            style={{ marginTop: 8 }}
                            onClick={() => onEditPaymentTab(tab)}
                          >
                            <IconEdit size={15} />
                            <span>Cambiar forma de pago</span>
                          </button>
                        )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
