import { useMemo, useRef, useState } from 'react';
import {
  buildAllocationFromNativeAmount,
  computeCashChange,
  computeTipAmounts,
  evaluateSplitTenderBalance,
  evaluateTipSanity,
  finalizeSplitTenderAllocations,
  MAX_MIXED_PAYMENT_CHANNELS,
  type SplitTenderInputLine,
} from '../data/accounting.ts';
import type {
  InternalConsumptionCategory,
  PaymentAllocation,
  PaymentChannelConfig,
  PaymentChannelId,
} from '../types.ts';
import { PAGO_MOVIL_CHANNEL_IDS } from '../types.ts';
import {
  bsToUsd,
  formatBs,
  formatUsd,
  parseDecimalInput,
  round2,
  usdToBs,
} from '../utils/format.ts';
import { compressReceiptImage } from '../utils/imageCompress.ts';
import { IconCheck, IconClose, IconPlus } from './Icons';

export type CollectorMode = 'single' | 'mixed' | 'debt' | 'courtesy';

export interface PendingReceiptUpload {
  channelId: PaymentChannelId;
  dataUrl: string;
  reference?: string;
  allocationIndex?: number;
}

interface TenderLine {
  id: string;
  channelId: PaymentChannelId;
  rawAmount: string;
  reference: string;
  captureDataUrl?: string;
}

type ReceiptUploadTarget =
  | { scope: 'single' }
  | { scope: 'tender'; tenderId: string }
  | null;

interface PaymentCollectorProps {
  channels: PaymentChannelConfig[];
  totalUsd: number;
  totalBs: number;
  bcvRate: number;
  allowDebt?: boolean;
  allowInternalCourtesy?: boolean;
  defaultMode?: CollectorMode;
  busy?: boolean;
  confirmPaidLabel: string;
  onConfirmPaid: (
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ) => void;
  onConfirmDebt?: (debtNote: string) => void;
  onConfirmInternalCourtesy?: (category: InternalConsumptionCategory, note: string) => void;
}

const MAX_TENDER_ROWS = 8;

export function PaymentCollector({
  channels,
  totalUsd,
  totalBs,
  bcvRate,
  allowDebt = false,
  allowInternalCourtesy = false,
  defaultMode = 'single',
  busy = false,
  confirmPaidLabel,
  onConfirmPaid,
  onConfirmDebt,
  onConfirmInternalCourtesy,
}: PaymentCollectorProps) {
  const activeChannels = useMemo(() => {
    const enabled = channels.filter((c) => c.enabled);
    return enabled.length > 0 ? enabled : channels;
  }, [channels]);

  const defaultPrimaryId = activeChannels[0]?.id ?? 'efectivo_usd';
  const defaultSplitFirstId: PaymentChannelId =
    activeChannels.find((c) => c.id === 'banesco_personal')?.id ?? defaultPrimaryId;
  const defaultSplitSecondId: PaymentChannelId =
    activeChannels.find((c) => c.id === 'punto_bancamiga')?.id ??
    activeChannels.find((c) => c.id !== defaultSplitFirstId)?.id ??
    defaultSplitFirstId;

  const nextTenderSeqRef = useRef(3);
  const resolvedDefaultMode: CollectorMode =
    defaultMode === 'courtesy' && !allowInternalCourtesy
      ? 'single'
      : defaultMode === 'debt' && !allowDebt
        ? 'single'
        : defaultMode;
  const [mode, setMode] = useState<CollectorMode>(resolvedDefaultMode);
  const [courtesyCategory, setCourtesyCategory] =
    useState<InternalConsumptionCategory>('jefe');
  const [courtesyNote, setCourtesyNote] = useState('');
  const [singleChannelId, setSingleChannelId] = useState<PaymentChannelId>(defaultPrimaryId);

  // Dynamic multi-tender lines: starts at 0 with Pago Móvil Banesco on top & Punto Bancamiga below
  const [tenders, setTenders] = useState<TenderLine[]>(() => [
    { id: 'tender_1', channelId: defaultSplitFirstId, rawAmount: '', reference: '' },
    { id: 'tender_2', channelId: defaultSplitSecondId, rawAmount: '', reference: '' },
  ]);

  // Optional Pago Móvil receipt photo & short reference for Single mode
  const receiptFileRef = useRef<HTMLInputElement | null>(null);
  const [receiptTarget, setReceiptTarget] = useState<ReceiptUploadTarget>(null);
  const [singlePmReferences, setSinglePmReferences] = useState<Record<string, string>>({});
  const [singlePmCaptures, setSinglePmCaptures] = useState<Record<string, string>>({});
  const [compressingReceipt, setCompressingReceipt] = useState(false);

  // Optional cash change helper (Efectivo $ / Efectivo Bs in single mode)
  const [cashReceivedRaw, setCashReceivedRaw] = useState('');

  // Separate optional tip (never added to Total Cobrado or Total Ventas)
  // Auto-follows the active channel currency unless the cashier picks $ or Bs manually.
  const [tipCurrencyOverride, setTipCurrencyOverride] = useState<'USD' | 'BS' | null>(null);
  const [tipRaw, setTipRaw] = useState('');
  const [tipHighConfirmed, setTipHighConfirmed] = useState(false);

  // Debt note
  const [debtNote, setDebtNote] = useState('');

  const channelMap = useMemo(
    () => new Map(activeChannels.map((c) => [c.id, c])),
    [activeChannels],
  );

  const resolvedSingleChannel = channelMap.get(singleChannelId) ?? activeChannels[0];

  const isSinglePagoMovil = Boolean(
    mode === 'single' &&
      resolvedSingleChannel &&
      PAGO_MOVIL_CHANNEL_IDS.has(resolvedSingleChannel.id),
  );

  const handleReceiptFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !receiptTarget) return;
    setCompressingReceipt(true);
    try {
      const dataUrl = await compressReceiptImage(file);
      if (receiptTarget.scope === 'single') {
        const chId = resolvedSingleChannel?.id;
        if (chId) {
          setSinglePmCaptures((prev) => ({ ...prev, [chId]: dataUrl }));
        }
      } else {
        const targetTenderId = receiptTarget.tenderId;
        setTenders((prev) =>
          prev.map((t) => (t.id === targetTenderId ? { ...t, captureDataUrl: dataUrl } : t)),
        );
      }
    } catch {
      // Ignore unreadable image gracefully
    } finally {
      setCompressingReceipt(false);
    }
  };

  const isCashSingle =
    mode === 'single' &&
    (resolvedSingleChannel?.id === 'efectivo_usd' || resolvedSingleChannel?.id === 'efectivo_bs');

  const cashCurrency: 'USD' | 'BS' =
    resolvedSingleChannel?.id === 'efectivo_usd' ? 'USD' : 'BS';

  const quickCashBills = useMemo(() => {
    if (!isCashSingle) return [];
    if (cashCurrency === 'USD') {
      const candidates = [5, 10, 20, 50, 100].filter((bill) => bill >= totalUsd);
      const unique = new Set<number>(candidates.slice(0, 4));
      return Array.from(unique);
    }
    const base = Math.max(1, totalBs);
    const steps = [100, 200, 500, 1000, 2000, 5000];
    const unique = new Set<number>();
    for (const step of steps) {
      const rounded = Math.ceil(base / step) * step;
      if (rounded >= base && rounded <= base * 5) {
        unique.add(rounded);
      }
      if (unique.size >= 4) break;
    }
    return Array.from(unique).sort((a, b) => a - b);
  }, [isCashSingle, cashCurrency, totalUsd, totalBs]);

  const cashChange = useMemo(() => {
    if (!isCashSingle) return null;
    const parsed = parseDecimalInput(cashReceivedRaw);
    if (!Number.isFinite(parsed) || parsed <= 0) return null;
    return computeCashChange({
      receivedAmount: parsed,
      currency: cashCurrency,
      totalUsd,
      totalBs,
      bcvRate,
    });
  }, [isCashSingle, cashReceivedRaw, cashCurrency, totalUsd, totalBs, bcvRate]);

  // Evaluated multi-tender rows (preserves 1-to-1 identity by tender.id)
  const resolvedTenders = useMemo(() => {
    const fallbackChannel = activeChannels[0];
    return tenders.map((tender) => {
      const channel = channelMap.get(tender.channelId) ?? fallbackChannel;
      const parsed = parseDecimalInput(tender.rawAmount);
      const nativeVal = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      const allocation: PaymentAllocation = channel
        ? buildAllocationFromNativeAmount(channel, nativeVal, bcvRate)
        : {
            channelId: tender.channelId,
            amountUsd: 0,
            amountBs: 0,
          };
      const refClean =
        channel && PAGO_MOVIL_CHANNEL_IDS.has(channel.id)
          ? tender.reference.trim().slice(0, 60)
          : '';
      if (refClean) {
        allocation.reference = refClean;
      }
      return {
        tender,
        channel,
        allocation,
      };
    });
  }, [tenders, channelMap, activeChannels, bcvRate]);

  const splitBalance = useMemo(
    () =>
      evaluateSplitTenderBalance(
        resolvedTenders.map((r) => r.allocation),
        totalUsd,
        totalBs,
        bcvRate,
      ),
    [resolvedTenders, totalUsd, totalBs, bcvRate],
  );

  const tipCurrency: 'USD' | 'BS' = useMemo(() => {
    if (tipCurrencyOverride) return tipCurrencyOverride;
    if (mode === 'single') {
      return resolvedSingleChannel?.nativeCurrency ?? 'USD';
    }
    if (mode === 'mixed') {
      const nonZeroCurrencies = new Set<'USD' | 'BS'>();
      for (const r of resolvedTenders) {
        if ((r.allocation.amountUsd > 0 || r.allocation.amountBs > 0) && r.channel) {
          nonZeroCurrencies.add(r.channel.nativeCurrency);
        }
      }
      if (nonZeroCurrencies.size === 1) {
        return Array.from(nonZeroCurrencies)[0];
      }
    }
    return 'USD';
  }, [tipCurrencyOverride, mode, resolvedSingleChannel, resolvedTenders]);

  const tipComputed = useMemo(
    () => computeTipAmounts(tipRaw, tipCurrency, bcvRate),
    [tipRaw, tipCurrency, bcvRate],
  );

  const tipSanity = useMemo(
    () => evaluateTipSanity(tipComputed.tipUsd, totalUsd),
    [tipComputed.tipUsd, totalUsd],
  );

  const tipBlockedBySanity =
    mode !== 'debt' && mode !== 'courtesy' && tipSanity.isUnusuallyHigh && !tipHighConfirmed;

  const handleAddTender = () => {
    if (tenders.length >= MAX_TENDER_ROWS) return;
    const lastChannelId = tenders[tenders.length - 1]?.channelId ?? defaultPrimaryId;
    const nextId = `tender_${nextTenderSeqRef.current}`;
    nextTenderSeqRef.current += 1;
    setTenders((prev) => [
      ...prev,
      { id: nextId, channelId: lastChannelId, rawAmount: '', reference: '' },
    ]);
  };

  const handleRemoveTender = (tenderId: string) => {
    setTenders((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((t) => t.id !== tenderId);
    });
  };

  const handleChangeTenderChannel = (tenderId: string, nextChannelId: PaymentChannelId) => {
    setTenders((prev) =>
      prev.map((t) =>
        t.id === tenderId
          ? {
              ...t,
              channelId: nextChannelId,
              // Clear PM capture if switching away from a Pago Móvil channel
              captureDataUrl: PAGO_MOVIL_CHANNEL_IDS.has(nextChannelId)
                ? t.captureDataUrl
                : undefined,
            }
          : t,
      ),
    );
  };

  const handleChangeTenderAmount = (tenderId: string, rawAmount: string) => {
    setTenders((prev) => prev.map((t) => (t.id === tenderId ? { ...t, rawAmount } : t)));
  };

  const handleFillRemaining = (tenderId: string) => {
    const target = resolvedTenders.find((r) => r.tender.id === tenderId);
    if (!target?.channel) return;
    const otherUsd = round2(
      resolvedTenders
        .filter((r) => r.tender.id !== tenderId)
        .reduce((sum, r) => sum + r.allocation.amountUsd, 0),
    );
    const otherBs = round2(
      resolvedTenders
        .filter((r) => r.tender.id !== tenderId)
        .reduce((sum, r) => sum + r.allocation.amountBs, 0),
    );
    const remUsd = Math.max(0, round2(totalUsd - otherUsd));
    const remBs = Math.max(0, round2(totalBs - otherBs));
    const fillValue = target.channel.nativeCurrency === 'USD' ? remUsd : remBs;
    handleChangeTenderAmount(tenderId, fillValue > 0 ? fillValue.toFixed(2) : '');
  };

  // One-tap 50/50 split across the first two tender rows (bimoneda aware)
  const handleSplitHalf = () => {
    if (totalUsd <= 0 && totalBs <= 0) return;
    setTenders((prev) => {
      const base =
        prev.length >= 2
          ? [...prev]
          : [
              prev[0] ?? {
                id: 'tender_1',
                channelId: defaultSplitFirstId,
                rawAmount: '',
                reference: '',
              },
              {
                id: `tender_${nextTenderSeqRef.current++}`,
                channelId: prev[0]?.channelId ?? defaultSplitSecondId,
                rawAmount: '',
                reference: '',
              },
            ];

      const first = base[0];
      const second = base[1];
      const ch1 = channelMap.get(first.channelId) ?? activeChannels[0];
      const ch2 = channelMap.get(second.channelId) ?? activeChannels[0];
      if (!ch1 || !ch2) return base;

      let amount1 = 0;
      let amount2 = 0;
      if (ch1.nativeCurrency === 'USD') {
        amount1 = round2(totalUsd / 2);
        const remUsd = Math.max(0, round2(totalUsd - amount1));
        const remBs = Math.max(0, round2(totalBs - usdToBs(amount1, bcvRate)));
        amount2 = ch2.nativeCurrency === 'USD' ? remUsd : remBs;
      } else {
        amount1 = round2(totalBs / 2);
        const remBs = Math.max(0, round2(totalBs - amount1));
        const remUsd = Math.max(0, round2(totalUsd - bsToUsd(amount1, bcvRate)));
        amount2 = ch2.nativeCurrency === 'BS' ? remBs : remUsd;
      }

      return base.map((item, idx) => {
        if (idx === 0) return { ...item, rawAmount: amount1 > 0 ? amount1.toFixed(2) : '' };
        if (idx === 1) return { ...item, rawAmount: amount2 > 0 ? amount2.toFixed(2) : '' };
        return { ...item, rawAmount: '' };
      });
    });
  };

  const handleSubmitPaid = () => {
    if (tipBlockedBySanity) return;
    if (mode === 'single') {
      if (!resolvedSingleChannel) return;
      const chId = resolvedSingleChannel.id;
      const safeUsd = round2(totalUsd);
      const safeBs = round2(totalBs);
      if (safeUsd === 0 && safeBs === 0) {
        onConfirmPaid(
          [],
          tipComputed.tipUsd,
          tipComputed.tipBs,
          tipComputed.tipUsd > 0 ? chId : undefined,
          undefined,
        );
        return;
      }
      const refClean = PAGO_MOVIL_CHANNEL_IDS.has(chId)
        ? singlePmReferences[chId]?.trim().slice(0, 60)
        : undefined;
      const captureUrl = PAGO_MOVIL_CHANNEL_IDS.has(chId) ? singlePmCaptures[chId] : undefined;
      const receiptUploads: PendingReceiptUpload[] = captureUrl
        ? [{ allocationIndex: 0, channelId: chId, dataUrl: captureUrl, reference: refClean }]
        : [];
      const singlePayment: PaymentAllocation[] = [
        {
          channelId: chId,
          amountUsd: safeUsd,
          amountBs: safeBs,
          labelSnapshot: resolvedSingleChannel.label,
          ...(refClean ? { reference: refClean } : {}),
        },
      ];
      onConfirmPaid(
        singlePayment,
        tipComputed.tipUsd,
        tipComputed.tipBs,
        tipComputed.tipUsd > 0 ? chId : undefined,
        receiptUploads.length > 0 ? receiptUploads : undefined,
      );
      return;
    }

    if (mode === 'mixed' && splitBalance.canConfirm) {
      const inputLines: SplitTenderInputLine[] = resolvedTenders.map(({ tender, channel, allocation }) => ({
        allocation,
        captureDataUrl:
          channel && PAGO_MOVIL_CHANNEL_IDS.has(channel.id) ? tender.captureDataUrl : undefined,
      }));
      const finalized = finalizeSplitTenderAllocations(inputLines, totalUsd, totalBs, bcvRate);
      const fallbackTipCh = finalized.payments[0]?.channelId ?? defaultPrimaryId;
      onConfirmPaid(
        finalized.payments,
        tipComputed.tipUsd,
        tipComputed.tipBs,
        tipComputed.tipUsd > 0 ? fallbackTipCh : undefined,
        finalized.receiptUploads.length > 0 ? finalized.receiptUploads : undefined,
      );
    }
  };

  return (
    <div className="form-stack">
      {/* Mode selector */}
      <div
        className={`segmented ${
          allowDebt && allowInternalCourtesy
            ? 'cols-4'
            : allowDebt || allowInternalCourtesy
              ? 'cols-3'
              : ''
        }`}
        style={
          allowDebt && allowInternalCourtesy
            ? { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }
            : undefined
        }
        role="tablist"
        aria-label="Forma de pago"
      >
        <button
          type="button"
          role="tab"
          id="collector-mode-single"
          aria-selected={mode === 'single'}
          className={`segmented-btn ${mode === 'single' ? 'active' : ''}`}
          onClick={() => setMode('single')}
        >
          1 canal
        </button>
        <button
          type="button"
          role="tab"
          id="collector-mode-mixed"
          aria-selected={mode === 'mixed'}
          className={`segmented-btn ${mode === 'mixed' ? 'active' : ''}`}
          onClick={() => setMode('mixed')}
        >
          Dividido
        </button>
        {allowDebt && (
          <button
            type="button"
            role="tab"
            id="collector-mode-debt"
            aria-selected={mode === 'debt'}
            className={`segmented-btn ${mode === 'debt' ? 'active' : ''}`}
            onClick={() => setMode('debt')}
          >
            Deuda
          </button>
        )}
        {allowInternalCourtesy && (
          <button
            type="button"
            role="tab"
            id="collector-mode-courtesy"
            aria-selected={mode === 'courtesy'}
            className={`segmented-btn ${mode === 'courtesy' ? 'active' : ''}`}
            onClick={() => setMode('courtesy')}
          >
            Interno
          </button>
        )}
      </div>

      {/* Single Channel Mode */}
      {mode === 'single' && (
        <div className="form-stack" style={{ gap: 10 }}>
          <div className="field-group">
            <span className="field-label">Canal de pago</span>
            <div className="payment-grid" role="radiogroup" aria-label="Canales de pago">
              {activeChannels.map((ch) => {
                const selected = resolvedSingleChannel?.id === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    id={`pay-channel-${ch.id}`}
                    className={`payment-option ${selected ? 'active' : ''}`}
                    onClick={() => {
                      setSingleChannelId(ch.id);
                      setCashReceivedRaw('');
                    }}
                  >
                    <span className="payment-option-label">{ch.label}</span>
                    <span className="payment-option-hint">
                      {ch.nativeCurrency === 'USD' ? 'USD' : 'Bs'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Cash Change Helper (Efectivo $ / Efectivo Bs) */}
          {isCashSingle && (
            <div className="card-elevated form-stack" id="cash-change-box" style={{ gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <label className="field-label" htmlFor="cash-received-input">
                  Vuelto ({cashCurrency === 'USD' ? 'Efectivo $' : 'Efectivo Bs'})
                </label>
                {cashReceivedRaw && (
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    onClick={() => setCashReceivedRaw('')}
                  >
                    Limpiar
                  </button>
                )}
              </div>

              {quickCashBills.length > 0 && (
                <div className="payment-wrap-chips">
                  {quickCashBills.map((bill) => {
                    const active = parseDecimalInput(cashReceivedRaw) === bill;
                    return (
                      <button
                        key={bill}
                        type="button"
                        id={`cash-bill-${bill}`}
                        className={`filter-chip tabular ${active ? 'active' : ''}`}
                        onClick={() => setCashReceivedRaw(String(bill))}
                      >
                        {cashCurrency === 'USD' ? `$${bill}` : `${bill.toLocaleString('en-US')} Bs`}
                      </button>
                    );
                  })}
                </div>
              )}

              <input
                id="cash-received-input"
                type="text"
                inputMode="decimal"
                className="field-input tabular"
                value={cashReceivedRaw}
                onChange={(e) => setCashReceivedRaw(e.target.value)}
                placeholder={
                  cashCurrency === 'USD'
                    ? `Con cuánto paga (ej. ${Math.max(5, Math.ceil(totalUsd / 5) * 5)})`
                    : `Con cuánto paga en Bs`
                }
              />

              {cashChange && (
                <div
                  id="cash-change-result"
                  className="kv-row tabular"
                  style={{ paddingTop: 4, borderTop: '1px solid var(--border-subtle)' }}
                >
                  <span className="kv-label">
                    {cashChange.isEnough ? 'Vuelto a dar' : 'Falta'}
                  </span>
                  <span
                    className="kv-value"
                    style={{
                      color: cashChange.isEnough
                        ? 'var(--lagoon-strong)'
                        : 'var(--accent-strong)',
                    }}
                  >
                    {formatUsd(Math.abs(cashChange.changeUsd))} ·{' '}
                    {formatBs(Math.abs(cashChange.changeBs))}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Optional Pago Móvil Capture & Reference (only on Pago Móvil channels) */}
          {isSinglePagoMovil && resolvedSingleChannel && (
            <div className="card-elevated form-stack" id="pago-movil-receipt-box" style={{ gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <label className="field-label" htmlFor="pm-reference-input">
                  Comprobante Pago Móvil (opcional)
                </label>
                {singlePmCaptures[resolvedSingleChannel.id] && (
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    style={{ color: 'var(--danger-text)' }}
                    onClick={() =>
                      setSinglePmCaptures((prev) => {
                        const next = { ...prev };
                        delete next[resolvedSingleChannel.id];
                        return next;
                      })
                    }
                  >
                    Quitar foto
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="pm-reference-input"
                  type="text"
                  inputMode="numeric"
                  className="field-input tabular"
                  style={{ flex: 1 }}
                  maxLength={16}
                  value={singlePmReferences[resolvedSingleChannel.id] ?? ''}
                  onChange={(e) =>
                    setSinglePmReferences((prev) => ({
                      ...prev,
                      [resolvedSingleChannel.id]: e.target.value,
                    }))
                  }
                  placeholder="Ref. (últimos 4–6 dígitos)"
                />
                <button
                  type="button"
                  id="btn-attach-pm-photo"
                  className={`btn btn-sm ${singlePmCaptures[resolvedSingleChannel.id] ? 'btn-lagoon' : 'btn-secondary'}`}
                  disabled={compressingReceipt}
                  onClick={() => {
                    setReceiptTarget({ scope: 'single' });
                    receiptFileRef.current?.click();
                  }}
                >
                  {compressingReceipt
                    ? 'Procesando…'
                    : singlePmCaptures[resolvedSingleChannel.id]
                      ? 'Foto lista ✓'
                      : 'Foto / Capture'}
                </button>
              </div>

              {singlePmCaptures[resolvedSingleChannel.id] && (
                <img
                  src={singlePmCaptures[resolvedSingleChannel.id]}
                  alt="Vista previa comprobante Pago Móvil"
                  style={{
                    width: '100%',
                    maxHeight: 150,
                    objectFit: 'contain',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-input)',
                  }}
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* Split Tender / Multi-Tender Mode ("Mitimiti") */}
      {mode === 'mixed' && (
        <div className="form-stack" style={{ gap: 10 }}>
          <div className="tender-toolbar">
            <div>
              <span className="field-label">Pagos parciales ({tenders.length})</span>
              <span className="tender-toolbar-sub">
                Puedes repetir el mismo canal o mezclar $ y Bs
              </span>
            </div>
            <div className="tender-toolbar-actions">
              {(totalUsd > 0 || totalBs > 0) && (
                <button
                  type="button"
                  id="btn-split-half"
                  className="btn btn-xs btn-secondary tabular"
                  onClick={handleSplitHalf}
                  title="Dividir total mitad y mitad"
                >
                  ÷ 2
                </button>
              )}
              <button
                type="button"
                id="btn-add-tender"
                className="btn btn-xs btn-lagoon"
                disabled={tenders.length >= MAX_TENDER_ROWS}
                onClick={handleAddTender}
              >
                <IconPlus size={14} />
                <span>Agregar pago</span>
              </button>
            </div>
          </div>

          <div className="form-stack" style={{ gap: 8 }}>
            {resolvedTenders.map(({ tender, channel, allocation }, idx) => {
              if (!channel) return null;
              const isPm = PAGO_MOVIL_CHANNEL_IDS.has(channel.id);
              const isCompressingThis =
                compressingReceipt &&
                receiptTarget?.scope === 'tender' &&
                receiptTarget.tenderId === tender.id;

              return (
                <div
                  key={tender.id}
                  className="mixed-split-card"
                  id={`mix-row-${tender.id}`}
                >
                  <div className="tender-card-head">
                    <select
                      id={`tender-channel-${idx}`}
                      className="tender-channel-select"
                      value={channel.id}
                      onChange={(e) =>
                        handleChangeTenderChannel(
                          tender.id,
                          e.target.value as PaymentChannelId,
                        )
                      }
                      aria-label={`Canal del pago ${idx + 1}`}
                    >
                      {activeChannels.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          {ch.label} ({ch.nativeCurrency === 'USD' ? '$' : 'Bs'})
                        </option>
                      ))}
                    </select>
                    {tenders.length > 1 && (
                      <button
                        type="button"
                        id={`tender-remove-${idx}`}
                        className="icon-btn tender-remove-btn"
                        onClick={() => handleRemoveTender(tender.id)}
                        aria-label={`Quitar pago ${idx + 1}`}
                        title="Quitar este pago"
                      >
                        <IconClose size={16} />
                      </button>
                    )}
                  </div>

                  <div className="tender-amount-row">
                    <input
                      id={`mix-input-${idx}`}
                      type="text"
                      inputMode="decimal"
                      className="mixed-amount-input tender-amount-field"
                      value={tender.rawAmount}
                      onChange={(e) => handleChangeTenderAmount(tender.id, e.target.value)}
                      placeholder={channel.nativeCurrency === 'USD' ? '$ 0.00' : '0.00 Bs'}
                      aria-label={`Monto del pago ${idx + 1} en ${channel.label}`}
                    />
                    <button
                      type="button"
                      id={`mix-fill-${idx}`}
                      className="btn btn-xs btn-lagoon tender-fill-btn"
                      onClick={() => handleFillRemaining(tender.id)}
                      title="Auto-rellenar el saldo restante"
                    >
                      Completar resto
                    </button>
                  </div>

                  <div className="tender-meta-row">
                    <span className="tender-currency-hint">
                      Pago #{idx + 1} · {channel.nativeCurrency === 'USD' ? 'USD $' : 'Bolívares'}
                    </span>
                    <span className="tender-equiv tabular">
                      {channel.nativeCurrency === 'USD'
                        ? `≈ ${formatBs(allocation.amountBs)}`
                        : `≈ ${formatUsd(allocation.amountUsd)}`}
                    </span>
                  </div>

                  {isPm && (
                    <div className="mixed-pm-receipt-row">
                      <input
                        id={`mix-pm-ref-${idx}`}
                        type="text"
                        inputMode="numeric"
                        className="field-input tabular"
                        style={{ flex: 1, minHeight: 38, fontSize: '0.82rem' }}
                        maxLength={16}
                        value={tender.reference}
                        onChange={(e) =>
                          setTenders((prev) =>
                            prev.map((t) =>
                              t.id === tender.id ? { ...t, reference: e.target.value } : t,
                            ),
                          )
                        }
                        placeholder="Ref. Pago Móvil (opcional)"
                        aria-label={`Referencia Pago Móvil para pago ${idx + 1}`}
                      />
                      <button
                        type="button"
                        id={`mix-pm-photo-${idx}`}
                        className={`btn btn-xs ${tender.captureDataUrl ? 'btn-lagoon' : 'btn-secondary'}`}
                        disabled={compressingReceipt}
                        onClick={() => {
                          setReceiptTarget({ scope: 'tender', tenderId: tender.id });
                          receiptFileRef.current?.click();
                        }}
                      >
                        {isCompressingThis
                          ? 'Procesando…'
                          : tender.captureDataUrl
                            ? 'Foto lista ✓'
                            : 'Capture'}
                      </button>
                      {tender.captureDataUrl && (
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost"
                          style={{ color: 'var(--danger-text)' }}
                          onClick={() =>
                            setTenders((prev) =>
                              prev.map((t) =>
                                t.id === tender.id ? { ...t, captureDataUrl: undefined } : t,
                              ),
                            )
                          }
                        >
                          Quitar
                        </button>
                      )}
                      {tender.captureDataUrl && (
                        <img
                          src={tender.captureDataUrl}
                          alt={`Comprobante Pago Móvil pago ${idx + 1}`}
                          style={{
                            width: '100%',
                            maxHeight: 120,
                            objectFit: 'contain',
                            borderRadius: 8,
                            border: '1px solid var(--border-subtle)',
                            background: 'var(--bg-input)',
                          }}
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Live balance & change card */}
          <div className="card-elevated tabular" id="mixed-balance-box">
            <div className="kv-row" style={{ paddingTop: 0 }}>
              <span className="kv-label">Cubierto</span>
              <span className="kv-value">
                {formatUsd(splitBalance.allocatedUsd)} · {formatBs(splitBalance.allocatedBs)}
              </span>
            </div>

            {splitBalance.exceedsChannelLimit ? (
              <div className="kv-row" id="split-limit-warning">
                <span className="kv-label" style={{ color: 'var(--danger-text)' }}>
                  Máx. {MAX_MIXED_PAYMENT_CHANNELS} canales distintos
                </span>
                <span className="kv-value" style={{ color: 'var(--danger-text)' }}>
                  {splitBalance.distinctChannelCount} elegidos
                </span>
              </div>
            ) : splitBalance.hasChangeDue ? (
              <div className="tender-change-banner" id="split-change-due">
                <div className="kv-row" style={{ padding: 0 }}>
                  <span className="kv-label" style={{ color: 'var(--lagoon-strong)', fontWeight: 700 }}>
                    Vuelto a dar
                  </span>
                  <span className="kv-value" style={{ color: 'var(--lagoon-strong)' }}>
                    {formatUsd(splitBalance.changeDueUsd)} · {formatBs(splitBalance.changeDueBs)}
                  </span>
                </div>
                <span className="tender-change-hint">
                  En Caja se registrará solo el ingreso neto exacto.
                </span>
              </div>
            ) : (
              <div className="kv-row">
                <span className="kv-label">
                  {splitBalance.isBalanced
                    ? 'Cuadre'
                    : splitBalance.isInvalidOverpay
                      ? 'Sobrepago digital'
                      : 'Restante'}
                </span>
                <span
                  className="kv-value"
                  style={{
                    color: splitBalance.isBalanced
                      ? 'var(--lagoon-strong)'
                      : splitBalance.isInvalidOverpay
                        ? 'var(--danger-text)'
                        : 'var(--accent-strong)',
                  }}
                >
                  {splitBalance.isBalanced
                    ? 'Cuadrado ✓'
                    : `${formatUsd(Math.abs(splitBalance.remainingUsd))} · ${formatBs(
                        Math.abs(splitBalance.remainingBs),
                      )}`}
                </span>
              </div>
            )}

            {splitBalance.isInvalidOverpay && !splitBalance.exceedsChannelLimit && (
              <div className="tender-inline-note is-danger">
                El monto en canales digitales supera el total de la cuenta.
              </div>
            )}

            {splitBalance.needsConsolidation && (
              <div className="tender-inline-note">
                Los pagos repetidos del mismo canal se agruparán al guardar.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Debt Mode */}
      {mode === 'debt' && allowDebt && (
        <div className="field-group">
          <label className="field-label" htmlFor="debt-note-input">
            Nota o cliente (opcional)
          </label>
          <input
            id="debt-note-input"
            type="text"
            className="field-input"
            value={debtNote}
            onChange={(e) => setDebtNote(e.target.value)}
            placeholder="Ej. Paga mañana"
            maxLength={80}
          />
        </div>
      )}

      {/* Internal Consumption / Courtesy Mode */}
      {mode === 'courtesy' && allowInternalCourtesy && (
        <div className="form-stack" style={{ gap: 10 }}>
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Pasa directo a <strong>Anuladas / Interno</strong> en Caja sin afectar el Fondo Caja ni
            los ingresos. El stock se descuenta normalmente.
          </p>
          <div className="field-group">
            <span className="field-label">Tipo</span>
            <div className="segmented cols-3">
              {(
                [
                  ['jefe', 'Jefe'],
                  ['cortesia', 'Cortesía'],
                  ['personal', 'Personal'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  id={`courtesy-cat-${key}`}
                  className={`segmented-btn ${courtesyCategory === key ? 'active' : ''}`}
                  onClick={() => setCourtesyCategory(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="courtesy-note-input">
              Nota (opcional)
            </label>
            <input
              id="courtesy-note-input"
              type="text"
              className="field-input"
              value={courtesyNote}
              onChange={(e) => setCourtesyNote(e.target.value)}
              placeholder="Ej. Amigo del jefe, cumpleaños…"
              maxLength={120}
            />
          </div>
        </div>
      )}

      {/* Optional Tip (Propinas) */}
      {mode !== 'debt' && mode !== 'courtesy' && (
        <div className="card-elevated form-stack" style={{ gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <label className="field-label" htmlFor="checkout-tip-input">
              Propina (opcional)
            </label>
            <div style={{ display: 'inline-flex', gap: 4 }}>
              <button
                type="button"
                id="tip-curr-usd"
                aria-pressed={tipCurrency === 'USD'}
                className={`btn btn-xs ${tipCurrency === 'USD' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setTipCurrencyOverride('USD');
                  setTipHighConfirmed(false);
                }}
              >
                $
              </button>
              <button
                type="button"
                id="tip-curr-bs"
                aria-pressed={tipCurrency === 'BS'}
                className={`btn btn-xs ${tipCurrency === 'BS' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setTipCurrencyOverride('BS');
                  setTipHighConfirmed(false);
                }}
              >
                Bs
              </button>
            </div>
          </div>

          <input
            id="checkout-tip-input"
            type="text"
            inputMode="decimal"
            className="field-input tabular"
            value={tipRaw}
            onChange={(e) => {
              setTipRaw(e.target.value);
              setTipHighConfirmed(false);
            }}
            placeholder={tipCurrency === 'USD' ? '$ 0.00' : '0.00 Bs'}
          />

          {tipComputed.tipUsd > 0 && (
            <span className="field-hint tabular">
              {tipCurrency === 'USD'
                ? `${formatUsd(tipComputed.tipUsd)} ≈ ${formatBs(tipComputed.tipBs)}`
                : `${formatBs(tipComputed.tipBs)} ≈ ${formatUsd(tipComputed.tipUsd)}`}
            </span>
          )}

          {tipSanity.isUnusuallyHigh && (
            <div className="banner warn" id="tip-high-warning" style={{ flexDirection: 'column', gap: 8 }}>
              <span className="tabular">{tipSanity.reason}</span>
              <label
                htmlFor="tip-high-confirm"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600 }}
              >
                <input
                  id="tip-high-confirm"
                  type="checkbox"
                  checked={tipHighConfirmed}
                  onChange={(e) => setTipHighConfirmed(e.target.checked)}
                />
                <span>Confirmo que la propina es {formatUsd(tipComputed.tipUsd)}</span>
              </label>
            </div>
          )}
        </div>
      )}

      <input
        ref={receiptFileRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleReceiptFileChange}
      />

      {/* Sticky Confirm CTA — always reachable without clipping */}
      <div className="collector-sticky-cta">
        {mode === 'courtesy' && allowInternalCourtesy ? (
          <button
            type="button"
            id="btn-confirm-courtesy"
            className="btn btn-lg btn-primary btn-block"
            disabled={busy}
            onClick={() => onConfirmInternalCourtesy?.(courtesyCategory, courtesyNote.trim())}
          >
            <IconCheck size={20} />
            <span>{busy ? 'Guardando…' : 'Registrar consumo interno / cortesía'}</span>
          </button>
        ) : mode === 'debt' && allowDebt ? (
          <button
            type="button"
            id="btn-confirm-debt"
            className="btn btn-lg btn-primary btn-block"
            disabled={busy}
            onClick={() => onConfirmDebt?.(debtNote.trim())}
          >
            <IconCheck size={20} />
            <span>{busy ? 'Guardando…' : 'Registrar deuda'}</span>
          </button>
        ) : (
          <button
            type="button"
            id="btn-confirm-checkout"
            className="btn btn-lg btn-primary btn-block"
            disabled={busy || tipBlockedBySanity || (mode === 'mixed' && !splitBalance.canConfirm)}
            onClick={handleSubmitPaid}
          >
            <IconCheck size={20} />
            <span>{busy ? 'Guardando…' : confirmPaidLabel}</span>
          </button>
        )}
      </div>
    </div>
  );
}
