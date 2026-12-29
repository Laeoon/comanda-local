import { useEffect, useMemo, useRef, useState } from 'react';
import { BottomSheet } from '../components/BottomSheet';
import {
  IconCheck,
  IconCopy,
  IconDownload,
  IconEye,
  IconEyeOff,
  IconShield,
  IconTrash,
} from '../components/Icons';
import { EditClosedPaymentSheet } from '../components/EditClosedPaymentSheet';
import { PaymentCollector, type PendingReceiptUpload } from '../components/PaymentCollector';
import {
  computeClosureSummary,
  extractJuridicoPayments,
  formatWhatsAppClosureText,
  type JuridicoPaymentEntry,
} from '../data/accounting.ts';
import { CajaCierrePanel } from './caja/CajaCierrePanel';
import { CajaDeudasPanel } from './caja/CajaDeudasPanel';
import { CajaJuridicosPanel } from './caja/CajaJuridicosPanel';
import { CajaTicketsPanel, type CajaHistoryFilter } from './caja/CajaTicketsPanel';
import type {
  ClosedTab,
  InternalConsumption,
  JuridicoCheck,
  PaymentAllocation,
  PaymentChannelConfig,
  PaymentChannelId,
  PaymentReceipt,
  ShiftCashFund,
  WasteLog,
} from '../types.ts';
import { copyPlainText } from '../utils/clipboard.ts';
import {
  formatBs,
  formatDayLabel,
  formatRate,
  formatTime,
  formatUsd,
  getPreviousDayKey,
  parseDecimalInput,
  round2,
} from '../utils/format.ts';
import {
  isScopeVisible,
  type AmountVisibilityMode,
} from '../utils/privacy.ts';

interface CajaViewProps {
  businessName: string;
  currentBcvRate: number;
  currentShiftDayKey: string;
  closedTabs: ClosedTab[];
  paymentChannels: PaymentChannelConfig[];
  cashFundsByDay: Record<string, ShiftCashFund>;
  defaultCashFund: ShiftCashFund;
  juridicoChecks?: Record<string, JuridicoCheck>;
  onToggleJuridicoCheck?: (entry: JuridicoPaymentEntry, checked: boolean) => void;
  wasteLogs?: WasteLog[];
  internalConsumption?: InternalConsumption[];
  canTurnOffStaff?: boolean;
  canCloseShift?: boolean;
  canClearCaja?: boolean;
  canToggleProducts?: boolean;
  offProductsCount?: number;
  amountVisibility?: AmountVisibilityMode;
  onChangeAmountVisibility?: (mode: AmountVisibilityMode) => void;
  onOpenAvailability?: () => void;
  onOpenDetailedSale?: () => void;
  onFetchReceipt?: (receiptId: string) => Promise<PaymentReceipt | null>;
  onLoadAllHistory?: () => Promise<number>;
  onCloseShift?: (dayKey: string, turnOffStaff: boolean) => void;
  onUpdateTodayCashFund: (dayKey: string, fund: ShiftCashFund) => Promise<boolean> | boolean | void;
  onSettleDebt: (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ) => Promise<boolean> | boolean | void;
  canEditClosedPayment?: boolean;
  onUpdateClosedTabPayments?: (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ) => Promise<boolean> | boolean | void;
  onExportBackup: () => void;
  onNotify: (message: string, tone?: 'success' | 'warn' | 'danger' | 'neutral') => void;
  onClearToday: (dayKey: string) => void;
  onClearAllHistory: () => void;
}

export function CajaView({
  businessName,
  currentBcvRate,
  currentShiftDayKey,
  closedTabs,
  paymentChannels,
  cashFundsByDay,
  defaultCashFund,
  juridicoChecks = {},
  onToggleJuridicoCheck,
  wasteLogs = [],
  internalConsumption = [],
  canTurnOffStaff = false,
  canCloseShift = false,
  canClearCaja = true,
  canToggleProducts = false,
  offProductsCount = 0,
  amountVisibility = 'hidden',
  onChangeAmountVisibility,
  onOpenAvailability,
  onOpenDetailedSale,
  onFetchReceipt,
  onLoadAllHistory,
  onCloseShift,
  onUpdateTodayCashFund,
  onSettleDebt,
  canEditClosedPayment = false,
  onUpdateClosedTabPayments,
  onExportBackup,
  onNotify,
  onClearToday,
  onClearAllHistory,
}: CajaViewProps) {
  const [cajaSection, setCajaSection] = useState<'cierre' | 'deudas' | 'juridicos'>('cierre');
  const [debtQuery, setDebtQuery] = useState('');
  const [juridicoFilter, setJuridicoFilter] = useState<'all' | 'pending' | 'checked'>('all');
  // 'current' = active night shift, 'all' = full history, or explicit YYYY-MM-DD shift key
  const [selectedPeriod, setSelectedPeriod] = useState<'current' | 'all' | string>('current');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [clearSheetOpen, setClearSheetOpen] = useState(false);
  const [closeShiftOpen, setCloseShiftOpen] = useState(false);
  const [settlingDebtTab, setSettlingDebtTab] = useState<ClosedTab | null>(null);
  const [settlingBusy, setSettlingBusy] = useState(false);
  const [editingPaymentTab, setEditingPaymentTab] = useState<ClosedTab | null>(null);
  const [viewingReceipt, setViewingReceipt] = useState<PaymentReceipt | null>(null);
  const [loadingReceiptId, setLoadingReceiptId] = useState<string | null>(null);
  const [loadingFullHistory, setLoadingFullHistory] = useState(false);
  const [channelFilter, setChannelFilter] = useState<'auto' | 'active' | 'all'>('auto');
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyFilter, setHistoryFilter] = useState<CajaHistoryFilter>('all');

  const showRevenue = isScopeVisible(amountVisibility, 'aggregate_revenue');
  const showChannels = isScopeVisible(amountVisibility, 'channel_breakdown');
  const showCashFund = isScopeVisible(amountVisibility, 'operational_cash_fund');
  const showDebt = isScopeVisible(amountVisibility, 'operational_debt');
  const showTips = isScopeVisible(amountVisibility, 'operational_tips');
  const showJuridicoPending = isScopeVisible(amountVisibility, 'juridico_pending');
  const showJuridicoChecked = isScopeVisible(amountVisibility, 'juridico_checked');
  const showTicketHeader = isScopeVisible(amountVisibility, 'ticket_detail');

  // Independent draft strings for Fondo Caja ($ and Bs never auto-convert into each other)
  const [draftFundUsd, setDraftFundUsd] = useState<string | null>(null);
  const [draftFundBs, setDraftFundBs] = useState<string | null>(null);
  const [optimisticFund, setOptimisticFund] = useState<{
    dayKey: string;
    fund: ShiftCashFund;
    baseUsd: number;
    baseBs: number;
    seq: number;
  } | null>(null);
  const fundTimerRef = useRef<number | null>(null);
  const pendingFundRef = useRef<{ dayKey: string; fund: ShiftCashFund } | null>(null);
  const saveSeqRef = useRef(0);
  const onUpdateFundRef = useRef(onUpdateTodayCashFund);
  const storedCashFundRef = useRef<ShiftCashFund>(defaultCashFund);
  useEffect(() => {
    onUpdateFundRef.current = onUpdateTodayCashFund;
  }, [onUpdateTodayCashFund]);

  const flushPendingFund = () => {
    if (fundTimerRef.current !== null) {
      window.clearTimeout(fundTimerRef.current);
      fundTimerRef.current = null;
    }
    const pending = pendingFundRef.current;
    if (pending) {
      pendingFundRef.current = null;
      const seq = saveSeqRef.current + 1;
      saveSeqRef.current = seq;
      const base = storedCashFundRef.current;
      setOptimisticFund({
        dayKey: pending.dayKey,
        fund: pending.fund,
        baseUsd: round2(base.usd),
        baseBs: round2(base.bs),
        seq,
      });
      const result = onUpdateFundRef.current(pending.dayKey, pending.fund);
      if (result && typeof (result as Promise<boolean>).then === 'function') {
        void (result as Promise<boolean>).then((ok) => {
          if (ok === false) {
            setOptimisticFund((prev) => (prev && prev.seq === seq ? null : prev));
          }
        });
      } else if (result === false) {
        setOptimisticFund((prev) => (prev && prev.seq === seq ? null : prev));
      }
    }
  };

  useEffect(() => {
    return () => {
      if (fundTimerRef.current !== null) {
        window.clearTimeout(fundTimerRef.current);
      }
      const pending = pendingFundRef.current;
      if (pending) {
        pendingFundRef.current = null;
        void onUpdateFundRef.current(pending.dayKey, pending.fund);
      }
    };
  }, []);

  const scheduleCashFundSave = (dayKey: string, fund: ShiftCashFund) => {
    pendingFundRef.current = { dayKey, fund };
    if (fundTimerRef.current !== null) {
      window.clearTimeout(fundTimerRef.current);
    }
    fundTimerRef.current = window.setTimeout(() => {
      flushPendingFund();
    }, 450);
  };

  const prevShiftDayKey = useMemo(
    () => getPreviousDayKey(currentShiftDayKey),
    [currentShiftDayKey],
  );

  const activeDayKey =
    selectedPeriod === 'current'
      ? currentShiftDayKey
      : selectedPeriod === 'all'
        ? currentShiftDayKey
        : selectedPeriod;

  const storedCashFund = cashFundsByDay[activeDayKey];
  const resolvedStoredFund = storedCashFund ?? defaultCashFund;
  useEffect(() => {
    storedCashFundRef.current = resolvedStoredFund;
  }, [resolvedStoredFund]);

  const storedChangedSinceOptimistic = Boolean(
    optimisticFund &&
      optimisticFund.dayKey === activeDayKey &&
      storedCashFund &&
      (round2(storedCashFund.usd) !== optimisticFund.baseUsd ||
        round2(storedCashFund.bs) !== optimisticFund.baseBs),
  );
  const activeCashFund =
    optimisticFund && optimisticFund.dayKey === activeDayKey && !storedChangedSinceOptimistic
      ? optimisticFund.fund
      : resolvedStoredFund;

  const fundUsdDisplay = draftFundUsd ?? String(activeCashFund.usd);
  const fundBsDisplay = draftFundBs ?? String(activeCashFund.bs);

  const selectPeriod = (next: 'current' | 'all' | string) => {
    flushPendingFund();
    setSelectedPeriod(next);
    setDraftFundUsd(null);
    setDraftFundBs(null);
  };

  // Count tabs per shift day and discover any older shifts beyond current & yesterday
  const { dayCounts, olderShiftDays } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tab of closedTabs) {
      counts.set(tab.dayKey, (counts.get(tab.dayKey) ?? 0) + 1);
    }
    const older = Array.from(counts.keys())
      .filter((k) => k !== currentShiftDayKey && k !== prevShiftDayKey)
      .sort((a, b) => b.localeCompare(a));
    return { dayCounts: counts, olderShiftDays: older };
  }, [closedTabs, currentShiftDayKey, prevShiftDayKey]);

  const visibleTabs = useMemo(() => {
    const filtered =
      selectedPeriod === 'all'
        ? closedTabs
        : closedTabs.filter((t) => t.dayKey === activeDayKey);
    return [...filtered].sort(
      (a, b) => new Date(b.closedAt).getTime() - new Date(a.closedAt).getTime(),
    );
  }, [closedTabs, selectedPeriod, activeDayKey]);

  const summary = useMemo(
    () => computeClosureSummary(visibleTabs, paymentChannels, activeCashFund),
    [visibleTabs, paymentChannels, activeCashFund],
  );

  // All unpaid debts across every day for the dedicated Deudas tab
  const allDebtTabs = useMemo(
    () =>
      closedTabs
        .filter((t) => t.status === 'debt')
        .sort((a, b) => new Date(b.closedAt).getTime() - new Date(a.closedAt).getTime()),
    [closedTabs],
  );

  // Juridical payments (Vzla Jurídico / Bancamiga Jurídico) for manual invoicing checklist
  const juridicoEntries = useMemo(
    () => extractJuridicoPayments(visibleTabs, paymentChannels),
    [visibleTabs, paymentChannels],
  );

  const juridicoSummary = useMemo(() => {
    let pendingCount = 0;
    let pendingUsd = 0;
    let pendingBs = 0;
    let checkedCount = 0;
    let checkedUsd = 0;
    let checkedBs = 0;
    for (const entry of juridicoEntries) {
      const isChecked = Boolean(juridicoChecks[entry.checkId]?.checked);
      if (isChecked) {
        checkedCount += 1;
        checkedUsd = round2(checkedUsd + entry.amountUsd);
        checkedBs = round2(checkedBs + entry.amountBs);
      } else {
        pendingCount += 1;
        pendingUsd = round2(pendingUsd + entry.amountUsd);
        pendingBs = round2(pendingBs + entry.amountBs);
      }
    }
    return {
      totalCount: juridicoEntries.length,
      pendingCount,
      pendingUsd,
      pendingBs,
      checkedCount,
      checkedUsd,
      checkedBs,
    };
  }, [juridicoEntries, juridicoChecks]);

  const handleFundUsdChange = (raw: string) => {
    setDraftFundUsd(raw);
    const parsed = parseDecimalInput(raw);
    const base =
      pendingFundRef.current && pendingFundRef.current.dayKey === activeDayKey
        ? pendingFundRef.current.fund
        : activeCashFund;
    const preserveStamp = {
      ...(base.closedAt ? { closedAt: base.closedAt } : {}),
      ...(base.closedByName ? { closedByName: base.closedByName } : {}),
    };
    if (Number.isFinite(parsed) && parsed >= 0) {
      scheduleCashFundSave(activeDayKey, { usd: round2(parsed), bs: base.bs, ...preserveStamp });
    } else if (raw.trim() === '') {
      scheduleCashFundSave(activeDayKey, { usd: 0, bs: base.bs, ...preserveStamp });
    }
  };

  const handleFundBsChange = (raw: string) => {
    setDraftFundBs(raw);
    const parsed = parseDecimalInput(raw);
    const base =
      pendingFundRef.current && pendingFundRef.current.dayKey === activeDayKey
        ? pendingFundRef.current.fund
        : activeCashFund;
    const preserveStamp = {
      ...(base.closedAt ? { closedAt: base.closedAt } : {}),
      ...(base.closedByName ? { closedByName: base.closedByName } : {}),
    };
    if (Number.isFinite(parsed) && parsed >= 0) {
      scheduleCashFundSave(activeDayKey, { usd: base.usd, bs: round2(parsed), ...preserveStamp });
    } else if (raw.trim() === '') {
      scheduleCashFundSave(activeDayKey, { usd: base.usd, bs: 0, ...preserveStamp });
    }
  };

  const selectedPeriodLabel =
    selectedPeriod === 'all'
      ? 'Historial completo'
      : selectedPeriod === 'current'
        ? `Turno (${formatDayLabel(currentShiftDayKey)})`
        : `Turno (${formatDayLabel(activeDayKey)})`;

  const visibleWasteLogs = useMemo(
    () =>
      selectedPeriod === 'all'
        ? wasteLogs
        : wasteLogs.filter((w) => w.dayKey === activeDayKey),
    [wasteLogs, selectedPeriod, activeDayKey],
  );

  const visibleInternal = useMemo(
    () =>
      selectedPeriod === 'all'
        ? internalConsumption
        : internalConsumption.filter((c) => c.dayKey === activeDayKey),
    [internalConsumption, selectedPeriod, activeDayKey],
  );

  const buildFullClosureText = () => {
    const base = formatWhatsAppClosureText({
      businessName,
      periodLabel: selectedPeriodLabel,
      currentBcvRate,
      summary,
    });
    const extra: string[] = [];
    if (visibleWasteLogs.length > 0) {
      extra.push('');
      extra.push(`*Mermas / Devueltos (aparte):* ${visibleWasteLogs.length}`);
      for (const w of visibleWasteLogs.slice(0, 15)) {
        extra.push(`• ${w.quantity}× ${w.itemName} — ${w.reason}`);
      }
    }
    if (visibleInternal.length > 0) {
      extra.push('');
      extra.push(`*Consumo interno / Cortesías (aparte):* ${visibleInternal.length}`);
      for (const c of visibleInternal.slice(0, 15)) {
        const tag = c.category === 'jefe' ? 'Jefe' : c.category === 'personal' ? 'Personal' : 'Cortesía';
        extra.push(`• ${c.quantity}× ${c.itemName} (${tag})`);
      }
    }
    return extra.length > 0 ? `${base}\n${extra.join('\n')}` : base;
  };

  const handleCopyWhatsApp = async () => {
    const ok = await copyPlainText(buildFullClosureText());
    onNotify(
      ok
        ? amountVisibility === 'full'
          ? 'Cierre copiado para WhatsApp.'
          : 'Cierre copiado para WhatsApp (montos reales).'
        : 'No se pudo copiar automáticamente.',
      ok ? 'success' : 'warn',
    );
  };

  const handleOpenReceipt = async (receiptId: string) => {
    if (!onFetchReceipt) return;
    setLoadingReceiptId(receiptId);
    try {
      const receipt = await onFetchReceipt(receiptId);
      if (receipt) {
        setViewingReceipt(receipt);
      } else {
        onNotify('No se encontró la foto del comprobante.', 'warn');
      }
    } catch {
      onNotify('Error al cargar el comprobante.', 'danger');
    } finally {
      setLoadingReceiptId(null);
    }
  };

  const prevCount = dayCounts.get(prevShiftDayKey) ?? 0;

  return (
    <div className="view-section">
      <div className="section-header" style={{ gap: 10, flexWrap: 'wrap' }}>
        <h2 className="section-title">Caja</h2>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {onOpenDetailedSale && (
            <button
              type="button"
              id="btn-caja-detallado"
              className="btn btn-lagoon btn-sm"
              onClick={onOpenDetailedSale}
            >
              <span>Detallado</span>
            </button>
          )}
          {canToggleProducts && onOpenAvailability && (
            <button
              type="button"
              id="btn-caja-availability"
              className="btn btn-secondary btn-sm"
              onClick={onOpenAvailability}
            >
              <span>Disponibilidad</span>
              {offProductsCount > 0 && (
                <span className="status-pill out tabular" style={{ marginLeft: 4 }}>
                  {offProductsCount} OFF
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onExportBackup}
            aria-label="Exportar respaldo"
          >
            <IconDownload size={16} />
            <span>Exportar</span>
          </button>
        </div>
      </div>

      {/* Privacy Visibility Control Bar (default: hidden **) */}
      {onChangeAmountVisibility && (
        <section className="privacy-bar" aria-label="Privacidad de montos en caja">
          <div className="privacy-segmented" role="group" aria-label="Nivel de visualización">
            <button
              type="button"
              id="caja-visibility-hidden"
              aria-pressed={amountVisibility === 'hidden'}
              className={`privacy-btn ${amountVisibility === 'hidden' ? 'active' : ''}`}
              onClick={() => onChangeAmountVisibility('hidden')}
            >
              <IconEyeOff size={16} />
              <span>Oculto (**)</span>
            </button>
            <button
              type="button"
              id="caja-visibility-partial"
              aria-pressed={amountVisibility === 'partial'}
              className={`privacy-btn ${amountVisibility === 'partial' ? 'active' : ''}`}
              onClick={() => onChangeAmountVisibility('partial')}
            >
              <IconShield size={16} />
              <span>Parcial</span>
            </button>
            <button
              type="button"
              id="caja-visibility-full"
              aria-pressed={amountVisibility === 'full'}
              className={`privacy-btn ${amountVisibility === 'full' ? 'active' : ''}`}
              onClick={() => onChangeAmountVisibility('full')}
            >
              <IconEye size={16} />
              <span>Completa</span>
            </button>
          </div>
          <div className="privacy-hint">
            <span>
              {amountVisibility === 'hidden'
                ? 'Montos protegidos en pantalla. Copiar para WhatsApp sigue incluyendo los reales.'
                : amountVisibility === 'partial'
                  ? 'Vista operativa: muestra Fondo, Deuda, Propinas y tickets. Totales de venta ocultos.'
                  : 'Mostrando cierre completo y desglose por canal.'}
            </span>
          </div>
        </section>
      )}

      {/* Section Switcher: Cierre de caja | Deudas | Jurídicos checklist */}
      <div className="segmented cols-3" role="tablist" aria-label="Secciones de caja" style={{ marginBottom: 8 }}>
        <button
          type="button"
          role="tab"
          id="caja-tab-cierre"
          aria-selected={cajaSection === 'cierre'}
          className={`segmented-btn ${cajaSection === 'cierre' ? 'active' : ''}`}
          onClick={() => setCajaSection('cierre')}
        >
          Cierre
        </button>
        <button
          type="button"
          role="tab"
          id="caja-tab-deudas"
          aria-selected={cajaSection === 'deudas'}
          className={`segmented-btn ${cajaSection === 'deudas' ? 'active' : ''}`}
          onClick={() => setCajaSection('deudas')}
        >
          Deudas
          {allDebtTabs.length > 0 && (
            <span
              className="status-pill debt tabular"
              style={{ marginLeft: 6, fontSize: '0.7rem', padding: '1px 6px' }}
            >
              {allDebtTabs.length}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          id="caja-tab-juridicos"
          aria-selected={cajaSection === 'juridicos'}
          className={`segmented-btn ${cajaSection === 'juridicos' ? 'active' : ''}`}
          onClick={() => setCajaSection('juridicos')}
        >
          Jurídicos
          {juridicoSummary.pendingCount > 0 && (
            <span
              className="status-pill debt tabular"
              style={{ marginLeft: 6, fontSize: '0.7rem', padding: '1px 6px' }}
            >
              {juridicoSummary.pendingCount}
            </span>
          )}
        </button>
      </div>

      {/* Period / Shift Selector (hidden in cross-day Deudas tab) */}
      {cajaSection !== 'deudas' && (
        <>
          <div className="segmented cols-3" role="tablist" aria-label="Periodo de caja">
            <button
              type="button"
              role="tab"
              id="caja-scope-today"
              aria-selected={selectedPeriod === 'current'}
              className={`segmented-btn ${selectedPeriod === 'current' ? 'active' : ''}`}
              onClick={() => selectPeriod('current')}
            >
              Turno ({formatDayLabel(currentShiftDayKey)})
            </button>
            <button
              type="button"
              role="tab"
              id="caja-scope-yesterday"
              aria-selected={selectedPeriod === prevShiftDayKey}
              className={`segmented-btn ${selectedPeriod === prevShiftDayKey ? 'active' : ''}`}
              onClick={() => selectPeriod(prevShiftDayKey)}
            >
              Ayer{prevCount > 0 ? ` (${prevCount})` : ''}
            </button>
            <button
              type="button"
              role="tab"
              id="caja-scope-all"
              aria-selected={selectedPeriod === 'all'}
              className={`segmented-btn ${selectedPeriod === 'all' ? 'active' : ''}`}
              onClick={() => selectPeriod('all')}
            >
              Todo ({closedTabs.length})
            </button>
          </div>

          {olderShiftDays.length > 0 && (
            <div className="chips-scroll" aria-label="Turnos anteriores">
              {olderShiftDays.map((dayKey) => {
                const count = dayCounts.get(dayKey) ?? 0;
                const active = selectedPeriod === dayKey;
                return (
                  <button
                    key={dayKey}
                    type="button"
                    id={`caja-day-chip-${dayKey}`}
                    className={`filter-chip tabular ${active ? 'active' : ''}`}
                    onClick={() => selectPeriod(dayKey)}
                  >
                    {formatDayLabel(dayKey)} ({count})
                  </button>
                );
              })}
            </div>
          )}

          {selectedPeriod === 'all' && onLoadAllHistory && (
            <button
              type="button"
              id="btn-load-full-history"
              className="btn btn-secondary btn-sm btn-block"
              disabled={loadingFullHistory}
              onClick={async () => {
                setLoadingFullHistory(true);
                try {
                  const count = await onLoadAllHistory();
                  onNotify(`Historial completo cargado (${count} cuentas).`, 'success');
                } catch {
                  onNotify('No se pudo cargar todo el historial.', 'danger');
                } finally {
                  setLoadingFullHistory(false);
                }
              }}
            >
              {loadingFullHistory ? 'Cargando historial…' : 'Cargar historial completo'}
            </button>
          )}
        </>
      )}

      {cajaSection === 'deudas' ? (
        <CajaDeudasPanel
          allDebtTabs={allDebtTabs}
          debtQuery={debtQuery}
          onChangeDebtQuery={setDebtQuery}
          showDebt={showDebt}
          businessName={businessName}
          onSettleDebtTab={setSettlingDebtTab}
          onNotify={onNotify}
        />
      ) : cajaSection === 'juridicos' ? (
        <CajaJuridicosPanel
          juridicoEntries={juridicoEntries}
          juridicoSummary={juridicoSummary}
          juridicoChecks={juridicoChecks}
          juridicoFilter={juridicoFilter}
          onChangeJuridicoFilter={setJuridicoFilter}
          showJuridicoPending={showJuridicoPending}
          showJuridicoChecked={showJuridicoChecked}
          onToggleJuridicoCheck={onToggleJuridicoCheck}
          canFetchReceipt={Boolean(onFetchReceipt)}
          loadingReceiptId={loadingReceiptId}
          onOpenReceipt={handleOpenReceipt}
        />
      ) : (
      <div className="caja-workspace">
        <CajaCierrePanel
          summary={summary}
          activeCashFund={activeCashFund}
          showCashFund={showCashFund}
          showChannels={showChannels}
          showRevenue={showRevenue}
          showDebt={showDebt}
          showTips={showTips}
          canClearCaja={canClearCaja}
          fundUsdDisplay={fundUsdDisplay}
          fundBsDisplay={fundBsDisplay}
          onFundUsdChange={handleFundUsdChange}
          onFundBsChange={handleFundBsChange}
          onFundUsdBlur={() => {
            flushPendingFund();
            setDraftFundUsd(null);
          }}
          onFundBsBlur={() => {
            flushPendingFund();
            setDraftFundBs(null);
          }}
          channelFilter={channelFilter}
          onChangeChannelFilter={setChannelFilter}
          onCopyWhatsApp={handleCopyWhatsApp}
          canCloseShift={canCloseShift}
          canTurnOffStaff={canTurnOffStaff}
          hasCloseShiftHandler={Boolean(onCloseShift)}
          onOpenCloseShift={() => setCloseShiftOpen(true)}
          visibleWasteLogs={visibleWasteLogs}
          visibleInternal={visibleInternal}
        />

        <CajaTicketsPanel
          businessName={businessName}
          selectedPeriod={selectedPeriod}
          selectedPeriodLabel={selectedPeriodLabel}
          visibleTabs={visibleTabs}
          paymentChannels={paymentChannels}
          amountVisibility={amountVisibility}
          showTicketHeader={showTicketHeader}
          canClearCaja={canClearCaja}
          canEditClosedPayment={canEditClosedPayment}
          hasUpdateClosedTabPayments={Boolean(onUpdateClosedTabPayments)}
          canFetchReceipt={Boolean(onFetchReceipt)}
          loadingReceiptId={loadingReceiptId}
          historyQuery={historyQuery}
          onChangeHistoryQuery={setHistoryQuery}
          historyFilter={historyFilter}
          onChangeHistoryFilter={setHistoryFilter}
          expandedId={expandedId}
          onChangeExpandedId={setExpandedId}
          onOpenClearSheet={() => setClearSheetOpen(true)}
          onOpenReceipt={handleOpenReceipt}
          onEditPaymentTab={setEditingPaymentTab}
          onNotify={onNotify}
        />
      </div>
      )}

      {/* Settle Debt Bottom Sheet */}
      <BottomSheet
        open={Boolean(settlingDebtTab)}
        title={`Liquidar deuda · ${settlingDebtTab?.nombre ?? ''}`}
        onClose={() => setSettlingDebtTab(null)}
        id="settle-debt-sheet"
      >
        {settlingDebtTab && (
          <div className="form-stack">
            <div className="card-elevated tabular" style={{ textAlign: 'center', padding: '14px 12px' }}>
              <div className="checkout-label">Monto pendiente</div>
              <div style={{ fontSize: '1.9rem', fontWeight: 900, lineHeight: 1.15, marginTop: 3 }}>
                {formatUsd(settlingDebtTab.totalUsd)}
              </div>
              <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--lagoon-strong)', marginTop: 2 }}>
                {formatBs(settlingDebtTab.totalBs)}
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: 6 }}>
                Tasa BCV: <strong>Bs {formatRate(settlingDebtTab.bcvRateSnapshot)}</strong>
              </div>
            </div>

            <PaymentCollector
              key={settlingDebtTab.id}
              channels={paymentChannels}
              totalUsd={settlingDebtTab.totalUsd}
              totalBs={settlingDebtTab.totalBs}
              bcvRate={settlingDebtTab.bcvRateSnapshot}
              allowDebt={false}
              busy={settlingBusy}
              confirmPaidLabel="Liquidar deuda"
              onConfirmPaid={async (payments, tipUsd, tipBs, tipChannelId, receiptUploads) => {
                if (settlingBusy) return;
                setSettlingBusy(true);
                try {
                  const ok = await onSettleDebt(
                    settlingDebtTab.id,
                    payments,
                    tipUsd,
                    tipBs,
                    tipChannelId,
                    receiptUploads,
                  );
                  if (ok !== false) {
                    setSettlingDebtTab(null);
                  }
                } finally {
                  setSettlingBusy(false);
                }
              }}
            />
          </div>
        )}
      </BottomSheet>

      {/* Pago Móvil Receipt Photo Preview Sheet */}
      <BottomSheet
        open={Boolean(viewingReceipt)}
        title="Comprobante Pago Móvil"
        onClose={() => setViewingReceipt(null)}
        id="receipt-preview-sheet"
      >
        {viewingReceipt && (
          <div className="form-stack">
            <div className="card-elevated tabular" style={{ fontSize: '0.84rem' }}>
              <div>
                <strong>{viewingReceipt.tabName}</strong> · {viewingReceipt.channelLabel}
              </div>
              <div style={{ color: 'var(--lagoon-strong)', fontWeight: 800, marginTop: 3 }}>
                {formatUsd(viewingReceipt.amountUsd)} · {formatBs(viewingReceipt.amountBs)}
              </div>
              {viewingReceipt.reference && (
                <div style={{ marginTop: 3 }}>Ref.: <strong>{viewingReceipt.reference}</strong></div>
              )}
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 3 }}>
                Subido por {viewingReceipt.uploadedByName} · {formatTime(viewingReceipt.createdAt)}
              </div>
            </div>
            <img
              src={viewingReceipt.dataUrl}
              alt={`Comprobante ${viewingReceipt.tabName}`}
              style={{
                width: '100%',
                maxHeight: '60dvh',
                objectFit: 'contain',
                borderRadius: 10,
                border: '1px solid var(--border-default)',
              }}
            />
          </div>
        )}
      </BottomSheet>

      {/* Formal Close Shift Sheet */}
      <BottomSheet
        open={closeShiftOpen}
        title="Cerrar turno"
        onClose={() => setCloseShiftOpen(false)}
        id="close-shift-sheet"
      >
        <div className="form-stack">
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
            Marca este turno como cerrado, copia el cierre completo para WhatsApp y decide si deseas apagar el acceso <strong>En turno</strong> del equipo operativo hasta la próxima jornada.
          </p>
          {canTurnOffStaff && (
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={async () => {
                await handleCopyWhatsApp();
                onCloseShift?.(activeDayKey, true);
                setCloseShiftOpen(false);
              }}
            >
              <IconCheck size={17} />
              <span>Cerrar turno, copiar y apagar equipo</span>
            </button>
          )}
          <button
            type="button"
            className={`btn ${canTurnOffStaff ? 'btn-secondary' : 'btn-primary'} btn-block`}
            onClick={async () => {
              await handleCopyWhatsApp();
              onCloseShift?.(activeDayKey, false);
              setCloseShiftOpen(false);
            }}
          >
            <IconCopy size={17} />
            <span>Cerrar turno y copiar cierre</span>
          </button>
        </div>
      </BottomSheet>

      {/* Clear Shift / History Confirmation Sheet */}
      <BottomSheet
        open={clearSheetOpen}
        title="Limpiar caja"
        onClose={() => setClearSheetOpen(false)}
        id="clear-caja-sheet"
      >
        <div className="form-stack">
          <div className="banner warn">
            <span>Esta acción no se puede deshacer.</span>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-block"
            onClick={onExportBackup}
          >
            <IconDownload size={18} />
            <span>Exportar respaldo</span>
          </button>

          {selectedPeriod !== 'all' ? (
            <button
              type="button"
              id="btn-confirm-clear-today"
              className="btn btn-danger btn-block"
              onClick={() => {
                onClearToday(activeDayKey);
                setClearSheetOpen(false);
              }}
            >
              <IconTrash size={17} />
              <span>Borrar cobros de este turno ({visibleTabs.length})</span>
            </button>
          ) : (
            <button
              type="button"
              id="btn-confirm-clear-all"
              className="btn btn-danger-solid btn-block"
              onClick={() => {
                onClearAllHistory();
                setClearSheetOpen(false);
              }}
            >
              <IconTrash size={17} />
              <span>Borrar historial ({closedTabs.length})</span>
            </button>
          )}
        </div>
      </BottomSheet>

      {/* Edit Payment Channel(s) on Closed Tab */}
      <EditClosedPaymentSheet
        tab={editingPaymentTab}
        channels={paymentChannels}
        onClose={() => setEditingPaymentTab(null)}
        onSave={async (tabId, payments, tipUsd, tipBs, tipChannelId, receiptUploads) => {
          const res = await onUpdateClosedTabPayments?.(
            tabId,
            payments,
            tipUsd,
            tipBs,
            tipChannelId,
            receiptUploads,
          );
          return res !== false;
        }}
      />
    </div>
  );
}
