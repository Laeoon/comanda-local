import type {
  ClosedTab,
  PaymentAllocation,
  PaymentChannelConfig,
  PaymentChannelId,
  ShiftCashFund,
} from '../types.ts';
import { CANONICAL_PAYMENT_CHANNELS, JURIDICO_CHANNEL_IDS } from '../types.ts';
import {
  bsToUsd,
  formatBs,
  formatRate,
  formatUsd,
  parseDecimalInput,
  round2,
  usdToBs,
} from '../utils/format.ts';

export const MAX_MIXED_PAYMENT_CHANNELS = 3;
export const TIP_HIGH_ABSOLUTE_USD = 200;
export const TIP_HIGH_MIN_RATIO_USD = 50;
export const TIP_HIGH_BILL_MULTIPLIER = 3;

export interface TipAmountsResult {
  tipUsd: number;
  tipBs: number;
}

export function computeTipAmounts(
  rawAmount: string,
  currency: 'USD' | 'BS',
  bcvRate: number,
): TipAmountsResult {
  const parsed = parseDecimalInput(rawAmount);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { tipUsd: 0, tipBs: 0 };
  }
  if (currency === 'USD') {
    const tipUsd = round2(parsed);
    return { tipUsd, tipBs: usdToBs(tipUsd, bcvRate) };
  }
  const tipBs = round2(parsed);
  return { tipUsd: bsToUsd(tipBs, bcvRate), tipBs };
}

export interface TipSanityResult {
  isUnusuallyHigh: boolean;
  reason: string | null;
}

export function evaluateTipSanity(tipUsd: number, totalUsd: number): TipSanityResult {
  const safeTip = round2(Math.max(0, tipUsd));
  const safeTotal = round2(Math.max(0, totalUsd));
  if (safeTip >= TIP_HIGH_ABSOLUTE_USD) {
    return {
      isUnusuallyHigh: true,
      reason: `Propina muy alta (${formatUsd(safeTip)}). Revisa si la escribiste en Bs en vez de $.`,
    };
  }
  const ratioThreshold = Math.max(TIP_HIGH_MIN_RATIO_USD, round2(safeTotal * TIP_HIGH_BILL_MULTIPLIER));
  if (safeTotal > 0 && safeTip > ratioThreshold) {
    return {
      isUnusuallyHigh: true,
      reason: `La propina (${formatUsd(safeTip)}) supera más de ${TIP_HIGH_BILL_MULTIPLIER}× la cuenta. Verifica si es en $ o Bs.`,
    };
  }
  return { isUnusuallyHigh: false, reason: null };
}

export interface ChannelClosureRow {
  channelId: PaymentChannelId;
  label: string;
  nativeCurrency: 'USD' | 'BS';
  enabled: boolean;
  count: number;
  totalUsd: number;
  totalBs: number;
}

export interface ClosureSummary {
  cashFund: ShiftCashFund;
  channelRows: ChannelClosureRow[];
  totalCobrado: {
    usd: number;
    bs: number;
    count: number;
  };
  deuda: {
    usd: number;
    bs: number;
    count: number;
    tabs: ClosedTab[];
  };
  totalVentas: {
    usd: number;
    bs: number;
    count: number;
  };
  propinas: {
    usd: number;
    bs: number;
    count: number;
  };
  distinctRates: number[];
  totalUnits: number;
  avgTicketUsd: number;
}

export interface MixedBalanceResult {
  allocatedUsd: number;
  allocatedBs: number;
  remainingUsd: number;
  remainingBs: number;
  isBalanced: boolean;
  isOverpaid: boolean;
}

export function buildAllocationFromNativeAmount(
  channel: PaymentChannelConfig,
  nativeAmount: number,
  bcvRate: number,
): PaymentAllocation {
  const safe = Math.max(0, round2(nativeAmount));
  if (channel.nativeCurrency === 'USD') {
    return {
      channelId: channel.id,
      amountUsd: safe,
      amountBs: usdToBs(safe, bcvRate),
      labelSnapshot: channel.label,
    };
  }
  return {
    channelId: channel.id,
    amountUsd: bsToUsd(safe, bcvRate),
    amountBs: safe,
    labelSnapshot: channel.label,
  };
}

export function evaluateMixedPaymentBalance(
  allocations: ReadonlyArray<PaymentAllocation>,
  targetUsd: number,
  targetBs: number,
  bcvRate: number,
): MixedBalanceResult {
  const validAllocations = allocations.filter((a) => a.amountUsd > 0 || a.amountBs > 0);
  const allocatedUsd = round2(validAllocations.reduce((sum, a) => sum + a.amountUsd, 0));
  const allocatedBs = round2(validAllocations.reduce((sum, a) => sum + a.amountBs, 0));
  const remainingUsd = round2(targetUsd - allocatedUsd);
  const remainingBs = round2(targetBs - allocatedBs);

  // Allow tiny 1-cent USD / proportional Bs rounding tolerance when mixing USD and Bs inputs
  const bsTolerance = Math.max(0.1, round2(0.015 * Math.max(1, bcvRate)));
  const isBalanced =
    validAllocations.length > 0 &&
    Math.abs(remainingUsd) <= 0.01 &&
    Math.abs(remainingBs) <= bsTolerance;
  const isOverpaid = !isBalanced && (remainingUsd < -0.01 || remainingBs < -bsTolerance);

  return {
    allocatedUsd,
    allocatedBs,
    remainingUsd,
    remainingBs,
    isBalanced,
    isOverpaid,
  };
}

export function isCashPaymentChannel(channelId: PaymentChannelId): boolean {
  return channelId === 'efectivo_usd' || channelId === 'efectivo_bs';
}

export interface SplitTenderBalanceResult extends MixedBalanceResult {
  validCount: number;
  distinctChannelCount: number;
  exceedsChannelLimit: boolean;
  needsConsolidation: boolean;
  hasChangeDue: boolean;
  changeDueUsd: number;
  changeDueBs: number;
  isInvalidOverpay: boolean;
  canConfirm: boolean;
}

export function evaluateSplitTenderBalance(
  allocations: ReadonlyArray<PaymentAllocation>,
  targetUsd: number,
  targetBs: number,
  bcvRate: number,
  maxChannels: number = MAX_MIXED_PAYMENT_CHANNELS,
): SplitTenderBalanceResult {
  const safeTargetUsd = round2(Math.max(0, targetUsd));
  const safeTargetBs = round2(Math.max(0, targetBs));
  const validAllocations = allocations.filter((a) => a.amountUsd > 0 || a.amountBs > 0);
  const allocatedUsd = round2(validAllocations.reduce((sum, a) => sum + a.amountUsd, 0));
  const allocatedBs = round2(validAllocations.reduce((sum, a) => sum + a.amountBs, 0));
  const remainingUsd = round2(safeTargetUsd - allocatedUsd);
  const remainingBs = round2(safeTargetBs - allocatedBs);

  const distinctChannels = new Set(validAllocations.map((a) => a.channelId));
  const distinctChannelCount = distinctChannels.size;
  const exceedsChannelLimit = distinctChannelCount > maxChannels;
  const needsConsolidation = !exceedsChannelLimit && validAllocations.length > maxChannels;

  // Special case: $0 total tab
  if (safeTargetUsd === 0 && safeTargetBs === 0) {
    const hasUnexpectedPay = validAllocations.length > 0;
    return {
      allocatedUsd,
      allocatedBs,
      remainingUsd,
      remainingBs,
      isBalanced: !hasUnexpectedPay,
      isOverpaid: hasUnexpectedPay,
      validCount: validAllocations.length,
      distinctChannelCount,
      exceedsChannelLimit,
      needsConsolidation: false,
      hasChangeDue: false,
      changeDueUsd: 0,
      changeDueBs: 0,
      isInvalidOverpay: hasUnexpectedPay,
      canConfirm: !hasUnexpectedPay,
    };
  }

  const bsTolerance = Math.max(0.1, round2(0.015 * Math.max(1, bcvRate)));
  const isExactBalanced =
    validAllocations.length > 0 &&
    Math.abs(remainingUsd) <= 0.01 &&
    Math.abs(remainingBs) <= bsTolerance;

  const isRawOverpaid =
    !isExactBalanced && (remainingUsd < -0.01 || remainingBs < -bsTolerance);

  let hasChangeDue = false;
  let changeDueUsd = 0;
  let changeDueBs = 0;
  let isInvalidOverpay = false;

  if (isRawOverpaid) {
    let cashUsd = 0;
    let cashBs = 0;
    let nonCashUsd = 0;
    let nonCashBs = 0;
    for (const alloc of validAllocations) {
      if (isCashPaymentChannel(alloc.channelId)) {
        cashUsd = round2(cashUsd + alloc.amountUsd);
        cashBs = round2(cashBs + alloc.amountBs);
      } else {
        nonCashUsd = round2(nonCashUsd + alloc.amountUsd);
        nonCashBs = round2(nonCashBs + alloc.amountBs);
      }
    }

    const nonCashExceedsTarget =
      nonCashUsd > safeTargetUsd + 0.01 || nonCashBs > safeTargetBs + bsTolerance;
    const hasCashToGiveChange = cashUsd > 0 || cashBs > 0;

    if (!nonCashExceedsTarget && hasCashToGiveChange) {
      hasChangeDue = true;
      changeDueUsd = Math.max(0, round2(allocatedUsd - safeTargetUsd));
      changeDueBs = Math.max(0, round2(allocatedBs - safeTargetBs));
      if (changeDueUsd === 0 && changeDueBs > 0) {
        changeDueUsd = bsToUsd(changeDueBs, bcvRate);
      } else if (changeDueBs === 0 && changeDueUsd > 0) {
        changeDueBs = usdToBs(changeDueUsd, bcvRate);
      }
    } else {
      isInvalidOverpay = true;
    }
  }

  const isBalanced = (isExactBalanced || hasChangeDue) && !exceedsChannelLimit;
  const canConfirm = isBalanced;

  return {
    allocatedUsd,
    allocatedBs,
    remainingUsd,
    remainingBs,
    isBalanced,
    isOverpaid: isInvalidOverpay,
    validCount: validAllocations.length,
    distinctChannelCount,
    exceedsChannelLimit,
    needsConsolidation,
    hasChangeDue,
    changeDueUsd,
    changeDueBs,
    isInvalidOverpay,
    canConfirm,
  };
}

export interface SplitTenderInputLine {
  allocation: PaymentAllocation;
  captureDataUrl?: string;
}

export interface FinalizedReceiptUpload {
  allocationIndex: number;
  channelId: PaymentChannelId;
  dataUrl: string;
  reference?: string;
}

export interface FinalizedSplitTenderResult {
  payments: PaymentAllocation[];
  receiptUploads: FinalizedReceiptUpload[];
  changeDueUsd: number;
  changeDueBs: number;
  wasConsolidated: boolean;
}

/**
 * Finalizes free-amount split tenders for persistence and Caja accounting:
 * 1. Deducts cash change due from cash tender lines so Caja records exact net revenue.
 * 2. Consolidates repeated channels only when line count exceeds `maxEntries` (Firestore cap).
 * 3. Normalizes cents so totals match targetUsd and targetBs exactly.
 */
export function finalizeSplitTenderAllocations(
  lines: ReadonlyArray<SplitTenderInputLine>,
  targetUsd: number,
  targetBs: number,
  bcvRate: number,
  maxEntries: number = MAX_MIXED_PAYMENT_CHANNELS,
): FinalizedSplitTenderResult {
  const safeTargetUsd = round2(Math.max(0, targetUsd));
  const safeTargetBs = round2(Math.max(0, targetBs));

  if (safeTargetUsd === 0 && safeTargetBs === 0) {
    return {
      payments: [],
      receiptUploads: [],
      changeDueUsd: 0,
      changeDueBs: 0,
      wasConsolidated: false,
    };
  }

  const nonZero = lines
    .filter((l) => l.allocation.amountUsd > 0 || l.allocation.amountBs > 0)
    .map((l) => ({
      allocation: {
        ...l.allocation,
        amountUsd: round2(l.allocation.amountUsd),
        amountBs: round2(l.allocation.amountBs),
      },
      captureDataUrl: l.captureDataUrl,
    }));

  if (nonZero.length === 0) {
    return {
      payments: [],
      receiptUploads: [],
      changeDueUsd: 0,
      changeDueBs: 0,
      wasConsolidated: false,
    };
  }

  const balance = evaluateSplitTenderBalance(
    nonZero.map((l) => l.allocation),
    safeTargetUsd,
    safeTargetBs,
    bcvRate,
    maxEntries,
  );

  let working = nonZero;

  // 1. Deduct change due from cash lines (last cash line first) so Caja stores exact net income
  if (balance.hasChangeDue) {
    let remUsd = balance.changeDueUsd;
    let remBs = balance.changeDueBs;
    for (let i = working.length - 1; i >= 0 && (remUsd > 0 || remBs > 0); i -= 1) {
      const entry = working[i];
      if (!isCashPaymentChannel(entry.allocation.channelId)) continue;
      const deductUsd = Math.min(entry.allocation.amountUsd, remUsd);
      const deductBs = Math.min(entry.allocation.amountBs, remBs);
      entry.allocation.amountUsd = round2(entry.allocation.amountUsd - deductUsd);
      entry.allocation.amountBs = round2(entry.allocation.amountBs - deductBs);
      remUsd = round2(remUsd - deductUsd);
      remBs = round2(remBs - deductBs);
    }
    working = working.filter((l) => l.allocation.amountUsd > 0 || l.allocation.amountBs > 0);
  }

  // 2. Consolidate repeated channels ONLY when total entries exceed Firestore limit
  let wasConsolidated = false;
  if (working.length > maxEntries) {
    const grouped = new Map<
      PaymentChannelId,
      {
        allocation: PaymentAllocation;
        refs: string[];
        captureDataUrl?: string;
      }
    >();

    for (const item of working) {
      const chId = item.allocation.channelId;
      const refClean = item.allocation.reference?.trim();
      const existing = grouped.get(chId);
      if (existing) {
        existing.allocation.amountUsd = round2(
          existing.allocation.amountUsd + item.allocation.amountUsd,
        );
        existing.allocation.amountBs = round2(
          existing.allocation.amountBs + item.allocation.amountBs,
        );
        if (refClean && !existing.refs.includes(refClean)) {
          existing.refs.push(refClean);
        }
        if (!existing.captureDataUrl && item.captureDataUrl) {
          existing.captureDataUrl = item.captureDataUrl;
        }
      } else {
        grouped.set(chId, {
          allocation: { ...item.allocation },
          refs: refClean ? [refClean] : [],
          captureDataUrl: item.captureDataUrl,
        });
      }
    }

    working = Array.from(grouped.values()).map((g) => {
      const mergedRef = g.refs.length > 0 ? g.refs.join(' / ').slice(0, 60) : undefined;
      const nextAlloc: PaymentAllocation = { ...g.allocation };
      if (mergedRef) {
        nextAlloc.reference = mergedRef;
      } else {
        delete nextAlloc.reference;
      }
      return {
        allocation: nextAlloc,
        captureDataUrl: g.captureDataUrl,
      };
    });
    wasConsolidated = true;
  }

  // 3. Normalize final allocations to exact targetUsd / targetBs
  const normalizedPayments = normalizeBalancedAllocations(
    working.map((l) => l.allocation),
    safeTargetUsd,
    safeTargetBs,
  );

  const receiptUploads: FinalizedReceiptUpload[] = [];
  working.forEach((item, idx) => {
    const finalPayment = normalizedPayments[idx];
    if (item.captureDataUrl && finalPayment) {
      receiptUploads.push({
        allocationIndex: idx,
        channelId: finalPayment.channelId,
        dataUrl: item.captureDataUrl,
        reference: finalPayment.reference,
      });
    }
  });

  return {
    payments: normalizedPayments,
    receiptUploads,
    changeDueUsd: balance.changeDueUsd,
    changeDueBs: balance.changeDueBs,
    wasConsolidated,
  };
}

/**
 * Normalizes a balanced set of payment allocations so the sum equals targetUsd and targetBs
 * to the exact cent without leaving 1-cent rounding drift in the accounting table.
 */
export function normalizeBalancedAllocations(
  allocations: ReadonlyArray<PaymentAllocation>,
  targetUsd: number,
  targetBs: number,
): PaymentAllocation[] {
  const nonZero = allocations
    .filter((a) => a.amountUsd > 0 || a.amountBs > 0)
    .map((a) => ({
      ...a,
      amountUsd: round2(a.amountUsd),
      amountBs: round2(a.amountBs),
    }));

  if (nonZero.length === 0) return [];

  if (nonZero.length === 1) {
    return [
      {
        ...nonZero[0],
        amountUsd: round2(targetUsd),
        amountBs: round2(targetBs),
      },
    ];
  }

  const head = nonZero.slice(0, -1).map((a) => ({ ...a }));
  const prefixUsd = round2(head.reduce((s, a) => s + a.amountUsd, 0));
  const prefixBs = round2(head.reduce((s, a) => s + a.amountBs, 0));
  const last = nonZero[nonZero.length - 1];
  let adjustedUsd = Math.max(0, round2(targetUsd - prefixUsd));
  let adjustedBs = Math.max(0, round2(targetBs - prefixBs));

  // Never silently drop the last payment channel (or its reference/receiptId) due to rounding overflow
  if (adjustedUsd === 0 && adjustedBs === 0) {
    let donorUsdIdx = -1;
    for (let i = 0; i < head.length; i += 1) {
      if (head[i].amountUsd > 0.01 && (donorUsdIdx === -1 || head[i].amountUsd > head[donorUsdIdx].amountUsd)) {
        donorUsdIdx = i;
      }
    }
    let donorBsIdx = -1;
    for (let i = 0; i < head.length; i += 1) {
      if (head[i].amountBs > 0.01 && (donorBsIdx === -1 || head[i].amountBs > head[donorBsIdx].amountBs)) {
        donorBsIdx = i;
      }
    }
    if (donorUsdIdx >= 0 && round2(targetUsd) > 0) {
      head[donorUsdIdx].amountUsd = round2(head[donorUsdIdx].amountUsd - 0.01);
      adjustedUsd = Math.max(0, round2(targetUsd - head.reduce((s, a) => s + a.amountUsd, 0)));
    }
    if (donorBsIdx >= 0 && round2(targetBs) > 0) {
      head[donorBsIdx].amountBs = round2(head[donorBsIdx].amountBs - 0.01);
      adjustedBs = Math.max(0, round2(targetBs - head.reduce((s, a) => s + a.amountBs, 0)));
    }
  }

  return [
    ...head,
    {
      ...last,
      amountUsd: adjustedUsd,
      amountBs: adjustedBs,
    },
  ];
}

/**
 * Updates the payment channel allocations of an already-closed tab without touching
 * any business snapshot fields (items, totals, rate, dayKey, closedAt, or inventory).
 */
export function updateClosedTabPayments(
  tab: ClosedTab,
  nextPayments: PaymentAllocation[],
  tipOverride?: {
    tipUsd: number;
    tipBs: number;
    tipChannelId?: PaymentChannelId;
  },
): ClosedTab {
  if (tipOverride) {
    const nextTipUsd = round2(tipOverride.tipUsd);
    const nextTipBs = round2(tipOverride.tipBs);
    const nextTipChannelId = nextTipUsd > 0 ? tipOverride.tipChannelId : undefined;
    const updated: ClosedTab = {
      ...tab,
      payments: nextPayments,
      tipUsd: nextTipUsd,
      tipBs: nextTipBs,
    };
    if (nextTipChannelId) {
      updated.tipChannelId = nextTipChannelId;
    } else {
      delete updated.tipChannelId;
    }
    return updated;
  }

  let nextTipChannelId = tab.tipChannelId;
  if (
    tab.tipUsd > 0 &&
    tab.payments.length === 1 &&
    nextPayments.length === 1 &&
    tab.tipChannelId === tab.payments[0].channelId
  ) {
    nextTipChannelId = nextPayments[0].channelId;
  }

  const updated: ClosedTab = {
    ...tab,
    payments: nextPayments,
  };
  if (nextTipChannelId) {
    updated.tipChannelId = nextTipChannelId;
  } else {
    delete updated.tipChannelId;
  }
  return updated;
}

/**
 * Computes the exact business cash closure summary:
 * - Fondo Caja is strictly informational (excluded from Total Cobrado & Total Ventas)
 * - 9 canonical payment channels sum into Total Cobrado
 * - Unpaid debt tabs sum into Deuda
 * - Total Ventas = Total Cobrado + Deuda
 * - Propinas are completely separate and NEVER added to Total Cobrado or Total Ventas
 */
export function computeClosureSummary(
  closedTabs: ReadonlyArray<ClosedTab>,
  channels: ReadonlyArray<PaymentChannelConfig> = CANONICAL_PAYMENT_CHANNELS,
  cashFund: ShiftCashFund = { usd: 11, bs: 1100 },
): ClosureSummary {
  const channelConfigMap = new Map(channels.map((ch) => [ch.id, ch]));

  const rowMap = new Map<PaymentChannelId, ChannelClosureRow>();
  for (const canonical of CANONICAL_PAYMENT_CHANNELS) {
    const cfg = channelConfigMap.get(canonical.id) ?? canonical;
    rowMap.set(canonical.id, {
      channelId: canonical.id,
      label: cfg.label,
      nativeCurrency: canonical.nativeCurrency,
      enabled: cfg.enabled,
      count: 0,
      totalUsd: 0,
      totalBs: 0,
    });
  }

  let paidCount = 0;
  let debtUsd = 0;
  let debtBs = 0;
  const debtTabs: ClosedTab[] = [];

  let tipUsd = 0;
  let tipBs = 0;
  let tipCount = 0;

  let totalUnits = 0;
  const rateSet = new Set<number>();

  for (const tab of closedTabs) {
    if (tab.status === 'voided') continue;
    rateSet.add(tab.bcvRateSnapshot);
    for (const item of tab.items) {
      totalUnits += item.cantidad;
    }

    if (tab.tipUsd > 0 || tab.tipBs > 0) {
      tipUsd = round2(tipUsd + tab.tipUsd);
      tipBs = round2(tipBs + tab.tipBs);
      tipCount += 1;
    }

    if (tab.status === 'debt') {
      debtUsd = round2(debtUsd + tab.totalUsd);
      debtBs = round2(debtBs + tab.totalBs);
      debtTabs.push(tab);
      continue;
    }

    paidCount += 1;
    const touchedChannels = new Set<PaymentChannelId>();
    for (const payment of tab.payments) {
      const row = rowMap.get(payment.channelId);
      if (!row) continue;
      row.totalUsd = round2(row.totalUsd + payment.amountUsd);
      row.totalBs = round2(row.totalBs + payment.amountBs);
      touchedChannels.add(payment.channelId);
    }
    for (const chId of touchedChannels) {
      const row = rowMap.get(chId);
      if (row) row.count += 1;
    }
  }

  const channelRows = CANONICAL_PAYMENT_CHANNELS.map((c) => rowMap.get(c.id)!);

  const totalCobradoUsd = round2(channelRows.reduce((sum, r) => sum + r.totalUsd, 0));
  const totalCobradoBs = round2(channelRows.reduce((sum, r) => sum + r.totalBs, 0));

  const totalVentasUsd = round2(totalCobradoUsd + debtUsd);
  const totalVentasBs = round2(totalCobradoBs + debtBs);
  const totalVentasCount = paidCount + debtTabs.length;

  const avgTicketUsd = totalVentasCount > 0 ? round2(totalVentasUsd / totalVentasCount) : 0;

  return {
    cashFund: {
      usd: round2(Math.max(0, cashFund.usd)),
      bs: round2(Math.max(0, cashFund.bs)),
    },
    channelRows,
    totalCobrado: {
      usd: totalCobradoUsd,
      bs: totalCobradoBs,
      count: paidCount,
    },
    deuda: {
      usd: debtUsd,
      bs: debtBs,
      count: debtTabs.length,
      tabs: debtTabs,
    },
    totalVentas: {
      usd: totalVentasUsd,
      bs: totalVentasBs,
      count: totalVentasCount,
    },
    propinas: {
      usd: tipUsd,
      bs: tipBs,
      count: tipCount,
    },
    distinctRates: Array.from(rateSet),
    totalUnits,
    avgTicketUsd,
  };
}

export interface WhatsAppClosureOptions {
  businessName: string;
  periodLabel: string;
  currentBcvRate: number;
  summary: ClosureSummary;
}

export function formatWhatsAppClosureText({
  businessName,
  periodLabel,
  currentBcvRate,
  summary,
}: WhatsAppClosureOptions): string {
  const lines: string[] = [];
  lines.push(`*CIERRE DE CAJA — ${businessName}*`);
  lines.push(`Periodo: ${periodLabel}`);
  lines.push(`Tasa BCV ref.: ${formatRate(currentBcvRate)} Bs/$`);
  lines.push('');
  lines.push(
    `*Fondo Caja:* ${formatUsd(summary.cashFund.usd)} / ${formatBs(summary.cashFund.bs)}`,
  );
  lines.push('_(Fondo inicial aparte, no suma a ventas)_');
  lines.push('');
  lines.push('*Canales con movimiento:*');

  const activeRows = summary.channelRows.filter((r) => r.totalUsd > 0 || r.totalBs > 0);
  if (activeRows.length === 0) {
    lines.push('• Sin cobros registrados');
  } else {
    for (const row of activeRows) {
      lines.push(`• ${row.label}: ${formatUsd(row.totalUsd)} | ${formatBs(row.totalBs)}`);
    }
  }

  lines.push('');
  lines.push(
    `*Total Cobrado:* ${formatUsd(summary.totalCobrado.usd)} | ${formatBs(summary.totalCobrado.bs)}`,
  );
  lines.push(
    `*Deuda:* ${formatUsd(summary.deuda.usd)} | ${formatBs(summary.deuda.bs)}${
      summary.deuda.count > 0 ? ` (${summary.deuda.count})` : ''
    }`,
  );
  if (summary.deuda.tabs.length > 0) {
    for (const debt of summary.deuda.tabs) {
      lines.push(`  - ${debt.nombre}: ${formatUsd(debt.totalUsd)} (${formatBs(debt.totalBs)})`);
    }
  }
  lines.push(
    `*Total Ventas:* ${formatUsd(summary.totalVentas.usd)} | ${formatBs(summary.totalVentas.bs)}`,
  );
  lines.push('');
  lines.push(
    `*Propinas (aparte):* ${formatUsd(summary.propinas.usd)} | ${formatBs(summary.propinas.bs)}`,
  );

  return lines.join('\n');
}

export interface CashChangeInput {
  receivedAmount: number;
  currency: 'USD' | 'BS';
  totalUsd: number;
  totalBs: number;
  bcvRate: number;
}

export interface CashChangeResult {
  receivedUsd: number;
  receivedBs: number;
  changeUsd: number;
  changeBs: number;
  isEnough: boolean;
}

/**
 * Computes cash change in both USD and Bs for Efectivo $ or Efectivo Bs payments.
 * Negative changeUsd/changeBs indicates remaining shortfall when received < total.
 */
export function computeCashChange({
  receivedAmount,
  currency,
  totalUsd,
  totalBs,
  bcvRate,
}: CashChangeInput): CashChangeResult {
  const safeReceived = Number.isFinite(receivedAmount) && receivedAmount > 0 ? round2(receivedAmount) : 0;

  if (currency === 'USD') {
    const changeUsd = round2(safeReceived - round2(totalUsd));
    const changeBs = usdToBs(changeUsd, bcvRate);
    return {
      receivedUsd: safeReceived,
      receivedBs: usdToBs(safeReceived, bcvRate),
      changeUsd,
      changeBs,
      isEnough: changeUsd >= -0.005,
    };
  }

  const changeBs = round2(safeReceived - round2(totalBs));
  const changeUsd = bsToUsd(changeBs, bcvRate);
  return {
    receivedUsd: bsToUsd(safeReceived, bcvRate),
    receivedBs: safeReceived,
    changeUsd,
    changeBs,
    isEnough: changeBs >= -0.05,
  };
}

export interface WhatsAppTabItem {
  nombre: string;
  cantidad: number;
  subtotalUsd: number;
}

export interface WhatsAppTabOptions {
  businessName: string;
  tabName: string;
  items: ReadonlyArray<WhatsAppTabItem>;
  totalUsd: number;
  totalBs: number;
  bcvRate: number;
  isDebt?: boolean;
  debtNote?: string;
}

export function formatWhatsAppTabText({
  businessName,
  tabName,
  items,
  totalUsd,
  totalBs,
  bcvRate,
  isDebt = false,
  debtNote,
}: WhatsAppTabOptions): string {
  const lines: string[] = [];
  lines.push(`*${businessName} — ${isDebt ? 'Cuenta pendiente' : 'Cuenta'}*`);
  lines.push(`*${tabName}*${debtNote ? ` (${debtNote})` : ''}`);
  lines.push('');
  for (const item of items) {
    lines.push(`• ${item.cantidad}× ${item.nombre}: ${formatUsd(item.subtotalUsd)}`);
  }
  lines.push('');
  lines.push(`*Total:* ${formatUsd(totalUsd)} | ${formatBs(totalBs)}`);
  lines.push(`Tasa BCV: Bs ${formatRate(bcvRate)}`);
  return lines.join('\n');
}

export interface JuridicoPaymentEntry {
  checkId: string;
  tabId: string;
  tabName: string;
  kind?: ClosedTab['kind'];
  dayKey: string;
  closedAt: string;
  bcvRateSnapshot: number;
  channelId: PaymentChannelId;
  channelLabel: string;
  amountUsd: number;
  amountBs: number;
  reference?: string;
  receiptId?: string;
  isMixed: boolean;
  closedByName?: string;
}

/**
 * Extracts every payment line paid into a juridical channel (vzla_juridico / bancamiga_juridico),
 * including partial allocations inside mixed payments, sorted newest-first.
 */
export function extractJuridicoPayments(
  closedTabs: ReadonlyArray<ClosedTab>,
  channels: ReadonlyArray<PaymentChannelConfig> = CANONICAL_PAYMENT_CHANNELS,
): JuridicoPaymentEntry[] {
  const channelLabels = new Map<PaymentChannelId, string>();
  for (const ch of CANONICAL_PAYMENT_CHANNELS) channelLabels.set(ch.id, ch.label);
  for (const ch of channels) channelLabels.set(ch.id, ch.label);

  const entries: JuridicoPaymentEntry[] = [];
  for (const tab of closedTabs) {
    if (tab.status !== 'paid') continue;
    const isMixed = tab.payments.length > 1;
    tab.payments.forEach((p, idx) => {
      if (!JURIDICO_CHANNEL_IDS.has(p.channelId)) return;
      entries.push({
        checkId: `${tab.id}__${idx}`,
        tabId: tab.id,
        tabName: tab.nombre,
        kind: tab.kind,
        dayKey: tab.dayKey,
        closedAt: tab.closedAt,
        bcvRateSnapshot: tab.bcvRateSnapshot,
        channelId: p.channelId,
        channelLabel: p.labelSnapshot ?? channelLabels.get(p.channelId) ?? p.channelId,
        amountUsd: round2(p.amountUsd),
        amountBs: round2(p.amountBs),
        reference: p.reference,
        receiptId: p.receiptId,
        isMixed,
        closedByName: tab.closedByName,
      });
    });
  }

  return entries.sort(
    (a, b) => new Date(b.closedAt).getTime() - new Date(a.closedAt).getTime(),
  );
}

export interface TopProductMetric {
  key: string;
  nombre: string;
  quantity: number;
  revenueUsd: number;
  revenueBs: number;
}

export interface ShiftInsights {
  totalTickets: number;
  paidCount: number;
  debtCount: number;
  detailedCount: number;
  totalUnits: number;
  avgTicketUsd: number;
  avgTicketBs: number;
  peakHourLabel: string | null;
  topProducts: TopProductMetric[];
}

function formatHourRangeLabel(hour24: number): string {
  const fmt = (h: number) => {
    const normalized = ((h % 24) + 24) % 24;
    if (normalized === 0) return '12:00 AM';
    if (normalized === 12) return '12:00 PM';
    return normalized > 12 ? `${normalized - 12}:00 PM` : `${normalized}:00 AM`;
  };
  return `${fmt(hour24)} – ${fmt(hour24 + 1)}`;
}

/**
 * Computes shift metrics (ticket average, units, peak hour, top 5 products)
 * intended strictly for Full View (`amountVisibility === 'full'`) inside Caja.
 */
export function computeShiftInsights(closedTabs: ReadonlyArray<ClosedTab>): ShiftInsights {
  const activeTabs = closedTabs.filter((t) => t.status !== 'voided');
  if (activeTabs.length === 0) {
    return {
      totalTickets: 0,
      paidCount: 0,
      debtCount: 0,
      detailedCount: 0,
      totalUnits: 0,
      avgTicketUsd: 0,
      avgTicketBs: 0,
      peakHourLabel: null,
      topProducts: [],
    };
  }

  let paidCount = 0;
  let debtCount = 0;
  let detailedCount = 0;
  let totalUnits = 0;
  let totalUsd = 0;
  let totalBs = 0;

  const hourBuckets = new Map<number, { count: number; revenueUsd: number }>();
  const productMap = new Map<string, TopProductMetric>();

  for (const tab of activeTabs) {
    if (tab.status === 'debt') debtCount += 1;
    else paidCount += 1;
    if (tab.kind === 'detallado') detailedCount += 1;

    totalUsd = round2(totalUsd + tab.totalUsd);
    totalBs = round2(totalBs + tab.totalBs);

    const closedDate = new Date(tab.closedAt);
    if (!Number.isNaN(closedDate.getTime())) {
      const h = closedDate.getHours();
      const prev = hourBuckets.get(h) ?? { count: 0, revenueUsd: 0 };
      hourBuckets.set(h, {
        count: prev.count + 1,
        revenueUsd: round2(prev.revenueUsd + tab.totalUsd),
      });
    }

    for (const item of tab.items) {
      totalUnits += item.cantidad;
      const key = item.productId || item.nombre.trim().toLowerCase();
      const prev = productMap.get(key);
      if (prev) {
        prev.quantity += item.cantidad;
        prev.revenueUsd = round2(prev.revenueUsd + item.subtotalUsd);
        prev.revenueBs = round2(prev.revenueBs + item.subtotalBs);
      } else {
        productMap.set(key, {
          key,
          nombre: item.nombre,
          quantity: item.cantidad,
          revenueUsd: round2(item.subtotalUsd),
          revenueBs: round2(item.subtotalBs),
        });
      }
    }
  }

  let peakHour: number | null = null;
  let peakStats: { count: number; revenueUsd: number } | null = null;
  for (const [hour, stats] of hourBuckets.entries()) {
    if (
      !peakStats ||
      stats.count > peakStats.count ||
      (stats.count === peakStats.count && stats.revenueUsd > peakStats.revenueUsd)
    ) {
      peakHour = hour;
      peakStats = stats;
    }
  }

  const topProducts = Array.from(productMap.values())
    .sort((a, b) => b.quantity - a.quantity || b.revenueUsd - a.revenueUsd)
    .slice(0, 5);

  const totalTickets = activeTabs.length;
  return {
    totalTickets,
    paidCount,
    debtCount,
    detailedCount,
    totalUnits,
    avgTicketUsd: round2(totalUsd / totalTickets),
    avgTicketBs: round2(totalBs / totalTickets),
    peakHourLabel: peakHour === null ? null : formatHourRangeLabel(peakHour),
    topProducts,
  };
}

export function formatWhatsAppInsightsText(params: {
  businessName: string;
  periodLabel: string;
  insights: ShiftInsights;
}): string {
  const { businessName, periodLabel, insights } = params;
  const lines: string[] = [];
  lines.push(`*MÉTRICAS DEL TURNO — ${businessName}*`);
  lines.push(`Periodo: ${periodLabel}`);
  lines.push(`• Cuentas: ${insights.totalTickets} (${insights.detailedCount} detallado)`);
  lines.push(`• Unidades vendidas: ${insights.totalUnits} uds`);
  lines.push(
    `• Ticket promedio: ${formatUsd(insights.avgTicketUsd)} | ${formatBs(insights.avgTicketBs)}`,
  );
  if (insights.peakHourLabel) {
    lines.push(`• Hora pico: ${insights.peakHourLabel}`);
  }
  if (insights.topProducts.length > 0) {
    lines.push('');
    lines.push('*Top productos:*');
    insights.topProducts.forEach((p, idx) => {
      lines.push(`${idx + 1}. ${p.quantity}× ${p.nombre} — ${formatUsd(p.revenueUsd)}`);
    });
  }
  return lines.join('\n');
}


