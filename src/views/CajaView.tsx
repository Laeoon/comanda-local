import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconDownload,
  IconEye,
  IconEyeOff,
  IconShield,
} from '../components/Icons';
import type { PendingReceiptUpload } from '../components/PaymentCollector';
import {
  computeClosureSummary,
  extractJuridicoPayments,
  formatWhatsAppClosureText,
  type JuridicoPaymentEntry,
} from '../data/accounting.ts';
import { CajaCierrePanel } from './caja/CajaCierrePanel';
import { CajaDeudasPanel } from './caja/CajaDeudasPanel';
import { CajaJuridicosPanel } from './caja/CajaJuridicosPanel';
import { CajaSheets } from './caja/CajaSheets';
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
  formatDayLabel,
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
  activeOperationalStaffCount?: number;
  onTurnOffAllStaff?: () => void;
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
  canVoidDebt?: boolean;
  onVoidDebt?: (tabId: string, reason: string, note: string) => Promise<boolean> | boolean | void;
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
  activeOperationalStaffCount = 0,
  onTurnOffAllStaff,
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
  canVoidDebt = false,
  onVoidDebt,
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
  const [voidingDebtTab, setVoidingDebtTab] = useState<ClosedTab | null>(null);
  const [voidingBusy, setVoidingBusy] = useState(false);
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
            id="btn-caja-export-backup"
            className="btn btn-secondary btn-sm"
            onClick={onExportBackup}
            aria-label="Descargar respaldo completo"
            title="Descargar respaldo completo"
          >
            <IconDownload size={16} />
            <span>Respaldo</span>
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
          canVoidDebt={canVoidDebt && Boolean(onVoidDebt)}
          onSettleDebtTab={setSettlingDebtTab}
          onVoidDebtTab={setVoidingDebtTab}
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
          activeOperationalStaffCount={activeOperationalStaffCount}
          onTurnOffAllStaff={onTurnOffAllStaff}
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

      <CajaSheets
        paymentChannels={paymentChannels}
        activeDayKey={activeDayKey}
        selectedPeriod={selectedPeriod}
        visibleTabsCount={visibleTabs.length}
        totalClosedTabsCount={closedTabs.length}
        canTurnOffStaff={canTurnOffStaff}
        activeOperationalStaffCount={activeOperationalStaffCount}
        settlingDebtTab={settlingDebtTab}
        settlingBusy={settlingBusy}
        onCloseSettleDebt={() => setSettlingDebtTab(null)}
        onSettleDebtSubmit={async (tabId, payments, tipUsd, tipBs, tipChannelId, receiptUploads) => {
          if (settlingBusy) return;
          setSettlingBusy(true);
          try {
            const ok = await onSettleDebt(
              tabId,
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
        voidingDebtTab={voidingDebtTab}
        voidingBusy={voidingBusy}
        onCloseVoidDebt={() => setVoidingDebtTab(null)}
        onConfirmVoidDebt={async (tabId, reason, note) => {
          if (voidingBusy || !onVoidDebt) return false;
          setVoidingBusy(true);
          try {
            const res = await onVoidDebt(tabId, reason, note);
            return res !== false;
          } finally {
            setVoidingBusy(false);
          }
        }}
        viewingReceipt={viewingReceipt}
        onCloseReceipt={() => setViewingReceipt(null)}
        closeShiftOpen={closeShiftOpen}
        onCloseShiftModal={() => setCloseShiftOpen(false)}
        onConfirmCloseShift={async (turnOffStaff) => {
          await handleCopyWhatsApp();
          onCloseShift?.(activeDayKey, turnOffStaff);
          setCloseShiftOpen(false);
        }}
        clearSheetOpen={clearSheetOpen}
        onCloseClearSheet={() => setClearSheetOpen(false)}
        onExportBackup={onExportBackup}
        onClearToday={onClearToday}
        onClearAllHistory={onClearAllHistory}
        editingPaymentTab={editingPaymentTab}
        onCloseEditPayment={() => setEditingPaymentTab(null)}
        onSaveEditPayment={async (tabId, payments, tipUsd, tipBs, tipChannelId, receiptUploads) => {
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
