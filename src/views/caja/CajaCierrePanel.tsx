import { useMemo } from 'react';
import { IconCheck, IconCopy } from '../../components/Icons';
import type { ClosureSummary } from '../../data/accounting.ts';
import type { InternalConsumption, ShiftCashFund, WasteLog } from '../../types.ts';
import { formatTime } from '../../utils/format.ts';
import { displayBs, displayUsd } from '../../utils/privacy.ts';

interface CajaCierrePanelProps {
  summary: ClosureSummary;
  activeCashFund: ShiftCashFund;
  showCashFund: boolean;
  showChannels: boolean;
  showRevenue: boolean;
  showDebt: boolean;
  showTips: boolean;
  canClearCaja: boolean;
  fundUsdDisplay: string;
  fundBsDisplay: string;
  onFundUsdChange: (raw: string) => void;
  onFundBsChange: (raw: string) => void;
  onFundUsdBlur: () => void;
  onFundBsBlur: () => void;
  channelFilter: 'auto' | 'active' | 'all';
  onChangeChannelFilter: (filter: 'auto' | 'active' | 'all') => void;
  onCopyWhatsApp: () => void;
  canCloseShift: boolean;
  canTurnOffStaff: boolean;
  activeOperationalStaffCount?: number;
  onTurnOffAllStaff?: () => void;
  hasCloseShiftHandler: boolean;
  onOpenCloseShift: () => void;
  visibleWasteLogs: WasteLog[];
  visibleInternal: InternalConsumption[];
}

export function CajaCierrePanel({
  summary,
  activeCashFund,
  showCashFund,
  showChannels,
  showRevenue,
  showDebt,
  showTips,
  canClearCaja,
  fundUsdDisplay,
  fundBsDisplay,
  onFundUsdChange,
  onFundBsChange,
  onFundUsdBlur,
  onFundBsBlur,
  channelFilter,
  onChangeChannelFilter,
  onCopyWhatsApp,
  canCloseShift,
  canTurnOffStaff,
  activeOperationalStaffCount = 0,
  onTurnOffAllStaff,
  hasCloseShiftHandler,
  onOpenCloseShift,
  visibleWasteLogs,
  visibleInternal,
}: CajaCierrePanelProps) {
  // Display channels with movement by default once there are sales, or let user show all 9
  const effectiveChannelFilter =
    channelFilter === 'auto'
      ? summary.totalCobrado.count > 0
        ? 'active'
        : 'all'
      : channelFilter;

  const visibleChannelRows = useMemo(() => {
    const base = summary.channelRows.filter((row) => row.enabled || row.totalUsd > 0 || row.totalBs > 0);
    if (effectiveChannelFilter === 'active') {
      return base.filter((row) => row.totalUsd > 0 || row.totalBs > 0);
    }
    return base;
  }, [summary.channelRows, effectiveChannelFilter]);

  const activeChannelCount = useMemo(
    () => summary.channelRows.filter((r) => r.totalUsd > 0 || r.totalBs > 0).length,
    [summary.channelRows],
  );

  return (
    <div className="caja-left-col">
      {/* EXACT BUSINESS CLOSURE CARD */}
      <section className="closure-card" id="caja-closure-card" aria-label="Cuadro de cierre de caja">
        {/* 1. Fondo Caja Editable Header (Independent $ and Bs fields) */}
        <div className="fondo-caja-bar">
          <div className="fondo-caja-head">
            <div className="fondo-caja-title" style={{ flexWrap: 'wrap' }}>
              <span>Fondo Caja</span>
              {activeCashFund.closedAt && (
                <span className="shift-closed-badge tabular" id="caja-shift-closed-badge">
                  <IconCheck size={12} />
                  <span>Turno cerrado · {formatTime(activeCashFund.closedAt)}</span>
                </span>
              )}
            </div>
            <span
              className={`tabular ${!showCashFund ? 'masked-value' : ''}`}
              style={{ fontSize: '0.78rem', color: 'var(--lagoon-strong)', fontWeight: 700 }}
            >
              {displayUsd(summary.cashFund.usd, showCashFund)} / {displayBs(summary.cashFund.bs, showCashFund)}
            </span>
          </div>

          {showCashFund ? (
            <div className="fondo-inputs-row">
              <label className="fondo-input-box" htmlFor="fondo-caja-usd">
                <span className="fondo-input-prefix">USD $</span>
                <input
                  id="fondo-caja-usd"
                  type="text"
                  inputMode="decimal"
                  className="fondo-input-field"
                  disabled={!canClearCaja && Boolean(activeCashFund.closedAt)}
                  value={fundUsdDisplay}
                  onChange={(e) => onFundUsdChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  onBlur={onFundUsdBlur}
                  aria-label="Fondo Caja en dólares"
                />
              </label>
              <label className="fondo-input-box" htmlFor="fondo-caja-bs">
                <span className="fondo-input-prefix">Bs</span>
                <input
                  id="fondo-caja-bs"
                  type="text"
                  inputMode="decimal"
                  className="fondo-input-field"
                  disabled={!canClearCaja && Boolean(activeCashFund.closedAt)}
                  value={fundBsDisplay}
                  onChange={(e) => onFundBsChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  onBlur={onFundBsBlur}
                  aria-label="Fondo Caja en bolívares"
                />
              </label>
            </div>
          ) : (
            <div className="fondo-masked-bar">
              Fondo protegido — toca <strong>Parcial</strong> o <strong>Completa</strong> para ver o editar.
            </div>
          )}
        </div>

        {/* Channel filter toolbar */}
        <div className="caja-channel-toolbar">
          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 700 }}>
            {effectiveChannelFilter === 'active'
              ? `Mostrando ${visibleChannelRows.length} con movimiento`
              : `Mostrando ${visibleChannelRows.length} canales`}
          </span>
          <button
            type="button"
            id="btn-toggle-caja-channels"
            className="btn btn-xs btn-ghost"
            onClick={() =>
              onChangeChannelFilter(effectiveChannelFilter === 'active' ? 'all' : 'active')
            }
          >
            {effectiveChannelFilter === 'active'
              ? 'Ver los 9 canales'
              : `Solo con movimiento (${activeChannelCount})`}
          </button>
        </div>

        {/* 2. Double-Column Table: Concepto | Totales $ | Total Bs. */}
        <table className="closure-table" id="caja-closure-table">
          <thead>
            <tr>
              <th>Concepto</th>
              <th className="num-col">Totales $</th>
              <th className="num-col">Total Bs.</th>
            </tr>
          </thead>
          <tbody>
            {visibleChannelRows.map((row) => {
              const isZero = row.totalUsd === 0 && row.totalBs === 0;
              return (
                <tr
                  key={row.channelId}
                  id={`closure-row-${row.channelId}`}
                  className={`${isZero ? 'is-zero' : ''} ${
                    row.nativeCurrency === 'USD' ? 'channel-usd' : ''
                  }`}
                >
                  <td className="concept-col">
                    {row.label}
                    {row.nativeCurrency === 'USD' && (
                      <span className="channel-tag-mini">USD</span>
                    )}
                  </td>
                  <td className={`num-col closure-num ${!showChannels ? 'masked-value' : ''}`}>
                    {displayUsd(row.totalUsd, showChannels)}
                  </td>
                  <td className={`num-col closure-num ${!showChannels ? 'masked-value' : ''}`}>
                    {displayBs(row.totalBs, showChannels)}
                  </td>
                </tr>
              );
            })}

            {/* Total Cobrado */}
            <tr className="row-cobrado" id="closure-row-total-cobrado">
              <td className="concept-col">Total Cobrado</td>
              <td
                className={`num-col closure-num ${!showRevenue ? 'masked-value' : ''}`}
                id="caja-total-cobrado-usd"
              >
                {displayUsd(summary.totalCobrado.usd, showRevenue)}
              </td>
              <td
                className={`num-col closure-num ${!showRevenue ? 'masked-value' : ''}`}
                id="caja-total-cobrado-bs"
              >
                {displayBs(summary.totalCobrado.bs, showRevenue)}
              </td>
            </tr>

            {/* Deuda */}
            <tr
              className={`row-deuda ${summary.deuda.count > 0 ? 'has-debt' : ''}`}
              id="closure-row-deuda"
            >
              <td className="concept-col">
                Deuda {summary.deuda.count > 0 ? `(${summary.deuda.count})` : ''}
              </td>
              <td
                className={`num-col closure-num ${!showDebt ? 'masked-value' : ''}`}
                id="caja-deuda-usd"
              >
                {displayUsd(summary.deuda.usd, showDebt)}
              </td>
              <td
                className={`num-col closure-num ${!showDebt ? 'masked-value' : ''}`}
                id="caja-deuda-bs"
              >
                {displayBs(summary.deuda.bs, showDebt)}
              </td>
            </tr>

            {/* Total Ventas = Total Cobrado + Deuda */}
            <tr className="row-ventas" id="closure-row-total-ventas">
              <td className="concept-col">Total Ventas</td>
              <td
                className={`num-col closure-num usd-val ${!showRevenue ? 'masked-value' : ''}`}
                id="caja-total-ventas-usd"
              >
                {displayUsd(summary.totalVentas.usd, showRevenue)}
              </td>
              <td
                className={`num-col closure-num bs-val ${!showRevenue ? 'masked-value' : ''}`}
                id="caja-total-ventas-bs"
              >
                {displayBs(summary.totalVentas.bs, showRevenue)}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      {/* 3. Propinas Block (Strictly separate below Total Ventas) */}
      <section className="propinas-block" id="caja-propinas-block" aria-label="Propinas">
        <div>
          <div style={{ fontWeight: 800, fontSize: '0.94rem' }}>Propinas</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Aparte ({summary.propinas.count})
          </div>
        </div>
        <div className="propinas-values">
          <strong
            id="caja-propinas-usd"
            className={!showTips ? 'masked-value' : ''}
            style={{ fontSize: '1rem', color: 'var(--accent-strong)' }}
          >
            {displayUsd(summary.propinas.usd, showTips)}
          </strong>
          <span
            id="caja-propinas-bs"
            className={!showTips ? 'masked-value' : ''}
            style={{ fontSize: '0.86rem', color: 'var(--lagoon-strong)', fontWeight: 700 }}
          >
            {displayBs(summary.propinas.bs, showTips)}
          </span>
        </div>
      </section>

      {/* Copy for WhatsApp Button */}
      <button
        type="button"
        id="btn-copy-whatsapp"
        className="btn btn-lagoon btn-block"
        onClick={onCopyWhatsApp}
      >
        <IconCopy size={18} />
        <span>Copiar cierre para WhatsApp</span>
      </button>

      {(canCloseShift || canTurnOffStaff) && hasCloseShiftHandler && (
        <button
          type="button"
          id="btn-formal-close-shift"
          className="btn btn-secondary btn-block"
          style={{ marginTop: 8 }}
          onClick={onOpenCloseShift}
        >
          <IconCheck size={17} />
          <span>
            {canTurnOffStaff && activeOperationalStaffCount > 0
              ? `Cerrar turno (${activeOperationalStaffCount} en turno)`
              : 'Cerrar turno'}
          </span>
        </button>
      )}

      {Boolean(activeCashFund.closedAt) &&
        canTurnOffStaff &&
        activeOperationalStaffCount > 0 &&
        onTurnOffAllStaff && (
          <div
            id="caja-active-staff-reminder"
            className="banner warn"
            style={{
              marginTop: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <span>
              {activeOperationalStaffCount === 1
                ? 'Queda 1 trabajador en turno tras cerrar caja.'
                : `Quedan ${activeOperationalStaffCount} trabajadores en turno tras cerrar caja.`}
            </span>
            <button
              type="button"
              id="btn-caja-turn-off-staff"
              className="btn btn-xs btn-secondary"
              onClick={onTurnOffAllStaff}
            >
              Apagar turno al equipo
            </button>
          </div>
        )}

      {visibleWasteLogs.length > 0 && (
        <section className="card form-stack" style={{ marginTop: 12, gap: 6 }} aria-label="Mermas del turno">
          <strong style={{ fontSize: '0.88rem', color: 'var(--danger-text)' }}>
            Mermas / Dañados ({visibleWasteLogs.length}) · aparte de ventas
          </strong>
          {visibleWasteLogs.slice(0, 12).map((w) => (
            <div key={w.id} className="kv-row" style={{ fontSize: '0.8rem' }}>
              <span>
                <strong>{w.quantity}×</strong> {w.itemName} · {w.reason}
              </span>
              <span style={{ color: 'var(--text-muted)' }}>{w.reportedByName}</span>
            </div>
          ))}
        </section>
      )}

      {visibleInternal.length > 0 && (
        <section className="card form-stack" style={{ marginTop: 10, gap: 6 }} aria-label="Consumo interno">
          <strong style={{ fontSize: '0.88rem', color: 'var(--lagoon-strong)' }}>
            Consumo interno / Cortesías ({visibleInternal.length}) · aparte de ventas
          </strong>
          {visibleInternal.slice(0, 12).map((c) => (
            <div key={c.id} className="kv-row" style={{ fontSize: '0.8rem' }}>
              <span>
                <strong>{c.quantity}×</strong> {c.itemName} (
                {c.category === 'jefe' ? 'Jefe' : c.category === 'personal' ? 'Personal' : 'Cortesía'})
              </span>
              <span style={{ color: 'var(--text-muted)' }}>{c.recordedByName}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
