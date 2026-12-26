import { useEffect, useMemo, useRef, useState } from 'react';
import { BottomSheet } from '../components/BottomSheet';
import {
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconDownload,
  IconEdit,
  IconEye,
  IconEyeOff,
  IconInfo,
  IconShield,
  IconTrash,
} from '../components/Icons';
import { EditClosedPaymentSheet } from '../components/EditClosedPaymentSheet';
import { PaymentCollector, type PendingReceiptUpload } from '../components/PaymentCollector';
import { SearchInput } from '../components/SearchInput';
import {
  computeClosureSummary,
  computeShiftInsights,
  extractJuridicoPayments,
  formatWhatsAppClosureText,
  formatWhatsAppInsightsText,
  formatWhatsAppTabText,
  type JuridicoPaymentEntry,
} from '../data/accounting.ts';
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
  getChannelLabel,
  getPreviousDayKey,
  normalizeText,
  parseDecimalInput,
  round2,
} from '../utils/format.ts';
import {
  displayBs,
  displayUsd,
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
  const [historyFilter, setHistoryFilter] = useState<'all' | 'paid' | 'debt' | 'detailed' | 'mixed'>('all');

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

  const insights = useMemo(() => computeShiftInsights(visibleTabs), [visibleTabs]);

  // All unpaid debts across every day for the dedicated Deudas tab
  const allDebtTabs = useMemo(
    () =>
      closedTabs
        .filter((t) => t.status === 'debt')
        .sort((a, b) => new Date(b.closedAt).getTime() - new Date(a.closedAt).getTime()),
    [closedTabs],
  );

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

  const filteredHistoryTabs = useMemo(() => {
    const q = normalizeText(historyQuery);
    return visibleTabs.filter((tab) => {
      if (historyFilter === 'paid' && tab.status !== 'paid') return false;
      if (historyFilter === 'debt' && tab.status !== 'debt') return false;
      if (historyFilter === 'detailed' && tab.kind !== 'detallado') return false;
      if (historyFilter === 'mixed' && !(tab.status === 'paid' && tab.payments.length > 1)) return false;
      if (!q) return true;
      const inName = normalizeText(tab.nombre).includes(q);
      const inDebtNote = tab.debtNote ? normalizeText(tab.debtNote).includes(q) : false;
      const inPayments = tab.payments.some(
        (p) =>
          (p.reference && normalizeText(p.reference).includes(q)) ||
          normalizeText(p.labelSnapshot ?? getChannelLabel(p.channelId, paymentChannels)).includes(q),
      );
      return inName || inDebtNote || inPayments;
    });
  }, [visibleTabs, historyFilter, historyQuery, paymentChannels]);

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

  const filteredJuridicoEntries = useMemo(() => {
    if (juridicoFilter === 'pending') {
      return juridicoEntries.filter((e) => !juridicoChecks[e.checkId]?.checked);
    }
    if (juridicoFilter === 'checked') {
      return juridicoEntries.filter((e) => Boolean(juridicoChecks[e.checkId]?.checked));
    }
    return juridicoEntries;
  }, [juridicoEntries, juridicoChecks, juridicoFilter]);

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
        <section className="form-stack" id="caja-deudas-panel" aria-label="Deudas pendientes">
          <div className="card-elevated tabular" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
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
              onChange={setDebtQuery}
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

                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      id={`btn-settle-debt-${debt.id}`}
                      className="btn btn-sm btn-primary"
                      style={{ flex: 1 }}
                      onClick={() => setSettlingDebtTab(debt)}
                    >
                      <IconCheck size={17} />
                      <span>Cobrar / Liquidar deuda</span>
                    </button>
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
      ) : cajaSection === 'juridicos' ? (
        <section className="form-stack" id="caja-juridicos-panel" aria-label="Pagos jurídicos por facturar">
          <div className="card-elevated tabular" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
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
              onClick={() => setJuridicoFilter('all')}
            >
              Todos ({juridicoSummary.totalCount})
            </button>
            <button
              type="button"
              id="juridico-filter-pending"
              className={`filter-chip tabular ${juridicoFilter === 'pending' ? 'active' : ''}`}
              onClick={() => setJuridicoFilter('pending')}
            >
              Pendientes ({juridicoSummary.pendingCount})
            </button>
            <button
              type="button"
              id="juridico-filter-checked"
              className={`filter-chip tabular ${juridicoFilter === 'checked' ? 'active' : ''}`}
              onClick={() => setJuridicoFilter('checked')}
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
                        {entry.receiptId && onFetchReceipt && (
                          <button
                            type="button"
                            className="btn btn-xs btn-lagoon"
                            disabled={loadingReceiptId === entry.receiptId}
                            onClick={() => handleOpenReceipt(entry.receiptId!)}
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
      ) : (
      <div className="caja-workspace">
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
                  onChange={(e) => handleFundUsdChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  onBlur={() => {
                    flushPendingFund();
                    setDraftFundUsd(null);
                  }}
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
                  onChange={(e) => handleFundBsChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  onBlur={() => {
                    flushPendingFund();
                    setDraftFundBs(null);
                  }}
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
              setChannelFilter(effectiveChannelFilter === 'active' ? 'all' : 'active')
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
            onClick={handleCopyWhatsApp}
          >
            <IconCopy size={18} />
            <span>Copiar cierre para WhatsApp</span>
          </button>

          {(canCloseShift || canTurnOffStaff) && onCloseShift && (
            <button
              type="button"
              id="btn-formal-close-shift"
              className="btn btn-secondary btn-block"
              style={{ marginTop: 8 }}
              onClick={() => setCloseShiftOpen(true)}
            >
              <IconCheck size={17} />
              <span>Cerrar turno</span>
            </button>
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
              onClick={() => setClearSheetOpen(true)}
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
              onChange={setHistoryQuery}
              placeholder="Buscar mesa, cliente, canal o ref..."
            />
            <div className="chips-scroll" role="tablist" aria-label="Filtrar cuentas cerradas">
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'paid', label: 'Pagas' },
                  { id: 'debt', label: 'Deuda' },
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
                  onClick={() => setHistoryFilter(chip.id)}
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
              const showCardAmount = showTicketHeader || isExpanded;
              const paymentSummaryLabel =
                tab.status === 'debt'
                  ? 'Deuda'
                  : tab.payments.length > 1
                    ? `Mixto (${tab.payments.length})`
                    : tab.payments[0]
                      ? getChannelLabel(tab.payments[0].channelId, paymentChannels)
                      : 'Cobrado';

              return (
                <article key={tab.id} className="closed-card" id={`closed-tab-${tab.id}`}>
                  <button
                    type="button"
                    className="closed-card-trigger"
                    onClick={() => setExpandedId(isExpanded ? null : tab.id)}
                    aria-expanded={isExpanded}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.95rem' }}>{tab.nombre}</strong>
                        {tab.kind === 'detallado' && (
                          <span className="status-pill neutral">Detallado</span>
                        )}
                        <span
                          className={`status-pill ${tab.status === 'debt' ? 'debt' : 'ok'}`}
                        >
                          {paymentSummaryLabel}
                        </span>
                        {tab.tipUsd > 0 && showCardAmount && (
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
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexShrink: 0 }}>
                      <div className="tabular" style={{ textAlign: 'right' }}>
                        <div
                          className={!showCardAmount ? 'masked-value' : ''}
                          style={{ fontSize: '0.96rem', fontWeight: 800 }}
                        >
                          {displayUsd(tab.totalUsd, showCardAmount)}
                        </div>
                        <div
                          className={!showCardAmount ? 'masked-value' : ''}
                          style={{ fontSize: '0.77rem', color: 'var(--lagoon-strong)', fontWeight: 700 }}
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
                                {p.receiptId && onFetchReceipt && (
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-lagoon"
                                    disabled={loadingReceiptId === p.receiptId}
                                    onClick={() => handleOpenReceipt(p.receiptId!)}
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
                        onUpdateClosedTabPayments && (
                          <button
                            type="button"
                            id={`btn-edit-payment-${tab.id}`}
                            className="btn btn-sm btn-secondary btn-block"
                            style={{ marginTop: 8 }}
                            onClick={() => setEditingPaymentTab(tab)}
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
