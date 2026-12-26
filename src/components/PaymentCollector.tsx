import { useMemo, useRef, useState } from 'react';
import {
  buildAllocationFromNativeAmount,
  computeCashChange,
  evaluateMixedPaymentBalance,
  MAX_MIXED_PAYMENT_CHANNELS,
  normalizeBalancedAllocations,
} from '../data/accounting.ts';
import type {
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
import { IconCheck } from './Icons';

export type CollectorMode = 'single' | 'mixed' | 'debt';

export interface PendingReceiptUpload {
  channelId: PaymentChannelId;
  dataUrl: string;
  reference?: string;
}

interface PaymentCollectorProps {
  channels: PaymentChannelConfig[];
  totalUsd: number;
  totalBs: number;
  bcvRate: number;
  allowDebt?: boolean;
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
}

export function PaymentCollector({
  channels,
  totalUsd,
  totalBs,
  bcvRate,
  allowDebt = false,
  busy = false,
  confirmPaidLabel,
  onConfirmPaid,
  onConfirmDebt,
}: PaymentCollectorProps) {
  const activeChannels = useMemo(() => {
    const enabled = channels.filter((c) => c.enabled);
    return enabled.length > 0 ? enabled : channels;
  }, [channels]);

  const defaultPrimaryId = activeChannels[0]?.id ?? 'efectivo_usd';
  const defaultSecondId =
    activeChannels.find((c) => c.id !== defaultPrimaryId)?.id ?? defaultPrimaryId;

  const [mode, setMode] = useState<CollectorMode>('single');
  const [singleChannelId, setSingleChannelId] = useState<PaymentChannelId>(defaultPrimaryId);
  const [mixedIds, setMixedIds] = useState<PaymentChannelId[]>(() =>
    defaultPrimaryId === defaultSecondId
      ? [defaultPrimaryId]
      : [defaultPrimaryId, defaultSecondId],
  );
  const [mixedInputs, setMixedInputs] = useState<Record<string, string>>({});

  // Optional Pago Móvil receipt photo & short reference (shown ONLY for Pago Móvil channels)
  const receiptFileRef = useRef<HTMLInputElement | null>(null);
  const [receiptTargetChannel, setReceiptTargetChannel] = useState<PaymentChannelId | null>(null);
  const [pmReferences, setPmReferences] = useState<Record<string, string>>({});
  const [pmCaptures, setPmCaptures] = useState<Record<string, string>>({});
  const [compressingReceipt, setCompressingReceipt] = useState(false);

  // Optional cash change helper (Efectivo $ / Efectivo Bs only)
  const [cashReceivedRaw, setCashReceivedRaw] = useState('');

  // Separate optional tip (never added to Total Cobrado or Total Ventas)
  const [tipCurrency, setTipCurrency] = useState<'USD' | 'BS'>('USD');
  const [tipRaw, setTipRaw] = useState('');

  // Debt note
  const [debtNote, setDebtNote] = useState('');

  const channelMap = useMemo(
    () => new Map(activeChannels.map((c) => [c.id, c])),
    [activeChannels],
  );

  const resolvedSingleChannel =
    channelMap.get(singleChannelId) ?? activeChannels[0];

  const isSinglePagoMovil = Boolean(
    mode === 'single' &&
      resolvedSingleChannel &&
      PAGO_MOVIL_CHANNEL_IDS.has(resolvedSingleChannel.id),
  );

  const handleReceiptFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const targetId = receiptTargetChannel ?? resolvedSingleChannel?.id;
    if (!file || !targetId) return;
    setCompressingReceipt(true);
    try {
      const dataUrl = await compressReceiptImage(file);
      setPmCaptures((prev) => ({ ...prev, [targetId]: dataUrl }));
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

  const mixedAllocations = useMemo(() => {
    return mixedIds
      .map((id) => {
        const ch = channelMap.get(id);
        if (!ch) return null;
        const parsed = parseDecimalInput(mixedInputs[id] ?? '');
        const nativeVal = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
        return buildAllocationFromNativeAmount(ch, nativeVal, bcvRate);
      })
      .filter((a): a is PaymentAllocation => a !== null);
  }, [mixedIds, channelMap, mixedInputs, bcvRate]);

  const mixedBalance = useMemo(
    () => evaluateMixedPaymentBalance(mixedAllocations, totalUsd, totalBs, bcvRate),
    [mixedAllocations, totalUsd, totalBs, bcvRate],
  );

  const tipComputed = useMemo(() => {
    const parsed = parseDecimalInput(tipRaw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return { tipUsd: 0, tipBs: 0 };
    }
    if (tipCurrency === 'USD') {
      const u = round2(parsed);
      return { tipUsd: u, tipBs: usdToBs(u, bcvRate) };
    }
    const b = round2(parsed);
    return { tipUsd: bsToUsd(b, bcvRate), tipBs: b };
  }, [tipRaw, tipCurrency, bcvRate]);

  const toggleMixedChannel = (id: PaymentChannelId) => {
    setMixedIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev;
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= MAX_MIXED_PAYMENT_CHANNELS) return prev;
      return [...prev, id];
    });
  };

  const handleFillRemaining = (channel: PaymentChannelConfig) => {
    // Remaining excluding this channel's current value
    const otherAllocations = mixedAllocations.filter((a) => a.channelId !== channel.id);
    const otherUsd = round2(otherAllocations.reduce((s, a) => s + a.amountUsd, 0));
    const otherBs = round2(otherAllocations.reduce((s, a) => s + a.amountBs, 0));
    const remUsd = Math.max(0, round2(totalUsd - otherUsd));
    const remBs = Math.max(0, round2(totalBs - otherBs));
    const fillValue = channel.nativeCurrency === 'USD' ? remUsd : remBs;
    setMixedInputs((prev) => ({
      ...prev,
      [channel.id]: fillValue > 0 ? fillValue.toFixed(2) : '',
    }));
  };

  const handleSubmitPaid = () => {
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
      const refClean = PAGO_MOVIL_CHANNEL_IDS.has(chId) ? pmReferences[chId]?.trim() : undefined;
      const captureUrl = PAGO_MOVIL_CHANNEL_IDS.has(chId) ? pmCaptures[chId] : undefined;
      const receiptUploads: PendingReceiptUpload[] = captureUrl
        ? [{ channelId: chId, dataUrl: captureUrl, reference: refClean }]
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

    if (mode === 'mixed' && mixedBalance.isBalanced) {
      const normalized = normalizeBalancedAllocations(mixedAllocations, totalUsd, totalBs).map(
        (alloc) => {
          const refClean = PAGO_MOVIL_CHANNEL_IDS.has(alloc.channelId)
            ? pmReferences[alloc.channelId]?.trim()
            : undefined;
          return refClean ? { ...alloc, reference: refClean } : alloc;
        },
      );
      const receiptUploads: PendingReceiptUpload[] = [];
      for (const alloc of normalized) {
        if (PAGO_MOVIL_CHANNEL_IDS.has(alloc.channelId) && pmCaptures[alloc.channelId]) {
          receiptUploads.push({
            channelId: alloc.channelId,
            dataUrl: pmCaptures[alloc.channelId],
            reference: alloc.reference,
          });
        }
      }
      onConfirmPaid(
        normalized,
        tipComputed.tipUsd,
        tipComputed.tipBs,
        tipComputed.tipUsd > 0 ? normalized[0]?.channelId : undefined,
        receiptUploads.length > 0 ? receiptUploads : undefined,
      );
    }
  };

  return (
    <div className="form-stack">
      {/* Mode selector */}
      <div
        className={`segmented ${allowDebt ? 'cols-3' : ''}`}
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
          Mixto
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
                {pmCaptures[resolvedSingleChannel.id] && (
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    style={{ color: 'var(--danger-text)' }}
                    onClick={() =>
                      setPmCaptures((prev) => {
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
                  value={pmReferences[resolvedSingleChannel.id] ?? ''}
                  onChange={(e) =>
                    setPmReferences((prev) => ({
                      ...prev,
                      [resolvedSingleChannel.id]: e.target.value,
                    }))
                  }
                  placeholder="Ref. (últimos 4–6 dígitos)"
                />
                <button
                  type="button"
                  id="btn-attach-pm-photo"
                  className={`btn btn-sm ${pmCaptures[resolvedSingleChannel.id] ? 'btn-lagoon' : 'btn-secondary'}`}
                  disabled={compressingReceipt}
                  onClick={() => {
                    setReceiptTargetChannel(resolvedSingleChannel.id);
                    receiptFileRef.current?.click();
                  }}
                >
                  {compressingReceipt
                    ? 'Procesando…'
                    : pmCaptures[resolvedSingleChannel.id]
                      ? 'Foto lista ✓'
                      : 'Foto / Capture'}
                </button>
              </div>

              {pmCaptures[resolvedSingleChannel.id] && (
                <img
                  src={pmCaptures[resolvedSingleChannel.id]}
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

      {/* Mixed Multi-Channel Mode */}
      {mode === 'mixed' && (
        <div className="form-stack" style={{ gap: 10 }}>
          <div className="field-group">
            <span className="field-label">
              Canales (máx. {MAX_MIXED_PAYMENT_CHANNELS})
            </span>
            <div className="payment-wrap-chips">
              {activeChannels.map((ch) => {
                const active = mixedIds.includes(ch.id);
                const limitReached = !active && mixedIds.length >= MAX_MIXED_PAYMENT_CHANNELS;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    id={`mix-toggle-${ch.id}`}
                    className={`filter-chip ${active ? 'active' : ''}`}
                    disabled={limitReached}
                    style={limitReached ? { opacity: 0.45 } : undefined}
                    onClick={() => toggleMixedChannel(ch.id)}
                  >
                    {ch.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="form-stack" style={{ gap: 8 }}>
            {mixedIds.map((id) => {
              const ch = channelMap.get(id);
              if (!ch) return null;
              const alloc = mixedAllocations.find((a) => a.channelId === id);
              const isPm = PAGO_MOVIL_CHANNEL_IDS.has(ch.id);
              return (
                <div key={id} className="mixed-split-card" id={`mix-row-${id}`}>
                  <div className="mixed-split-row">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.86rem', fontWeight: 700 }}>{ch.label}</div>
                      <div className="tabular" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {ch.nativeCurrency === 'USD'
                          ? formatBs(alloc?.amountBs ?? 0)
                          : formatUsd(alloc?.amountUsd ?? 0)}
                      </div>
                    </div>
                    <div className="mixed-split-controls">
                      <input
                        id={`mix-input-${id}`}
                        type="text"
                        inputMode="decimal"
                        className="mixed-amount-input"
                        value={mixedInputs[id] ?? ''}
                        onChange={(e) =>
                          setMixedInputs((prev) => ({ ...prev, [id]: e.target.value }))
                        }
                        placeholder={ch.nativeCurrency === 'USD' ? '$ 0.00' : '0.00 Bs'}
                        aria-label={`Monto en ${ch.label}`}
                      />
                      <button
                        type="button"
                        id={`mix-fill-${id}`}
                        className="btn btn-xs btn-lagoon"
                        onClick={() => handleFillRemaining(ch)}
                      >
                        Restante
                      </button>
                    </div>
                  </div>
                  {isPm && (
                    <div className="mixed-pm-receipt-row">
                      <input
                        id={`mix-pm-ref-${ch.id}`}
                        type="text"
                        inputMode="numeric"
                        className="field-input tabular"
                        style={{ flex: 1, minHeight: 36, fontSize: '0.82rem' }}
                        maxLength={16}
                        value={pmReferences[ch.id] ?? ''}
                        onChange={(e) =>
                          setPmReferences((prev) => ({
                            ...prev,
                            [ch.id]: e.target.value,
                          }))
                        }
                        placeholder="Ref. Pago Móvil (opcional)"
                        aria-label={`Referencia Pago Móvil para ${ch.label}`}
                      />
                      <button
                        type="button"
                        id={`mix-pm-photo-${ch.id}`}
                        className={`btn btn-xs ${pmCaptures[ch.id] ? 'btn-lagoon' : 'btn-secondary'}`}
                        disabled={compressingReceipt}
                        onClick={() => {
                          setReceiptTargetChannel(ch.id);
                          receiptFileRef.current?.click();
                        }}
                      >
                        {compressingReceipt && receiptTargetChannel === ch.id
                          ? 'Procesando…'
                          : pmCaptures[ch.id]
                            ? 'Foto lista'
                            : 'Capture'}
                      </button>
                      {pmCaptures[ch.id] && (
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost"
                          style={{ color: 'var(--danger-text)' }}
                          onClick={() =>
                            setPmCaptures((prev) => {
                              const next = { ...prev };
                              delete next[ch.id];
                              return next;
                            })
                          }
                        >
                          Quitar
                        </button>
                      )}
                      {pmCaptures[ch.id] && (
                        <img
                          src={pmCaptures[ch.id]}
                          alt={`Comprobante Pago Móvil ${ch.label}`}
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

          <div className="card-elevated tabular" id="mixed-balance-box">
            <div className="kv-row" style={{ paddingTop: 0 }}>
              <span className="kv-label">Asignado</span>
              <span className="kv-value">
                {formatUsd(mixedBalance.allocatedUsd)} · {formatBs(mixedBalance.allocatedBs)}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-label">
                {mixedBalance.isBalanced
                  ? 'Cuadre'
                  : mixedBalance.isOverpaid
                    ? 'Excedente'
                    : 'Restante'}
              </span>
              <span
                className="kv-value"
                style={{
                  color: mixedBalance.isBalanced
                    ? 'var(--lagoon-strong)'
                    : mixedBalance.isOverpaid
                      ? 'var(--danger-text)'
                      : 'var(--accent-strong)',
                }}
              >
                {mixedBalance.isBalanced
                  ? 'Cuadrado ✓'
                  : `${formatUsd(Math.abs(mixedBalance.remainingUsd))} · ${formatBs(
                      Math.abs(mixedBalance.remainingBs),
                    )}`}
              </span>
            </div>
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

      {/* Optional Tip (Propinas) */}
      {mode !== 'debt' && (
        <div className="card-elevated form-stack" style={{ gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <label className="field-label" htmlFor="checkout-tip-input">
              Propina (opcional)
            </label>
            <div style={{ display: 'inline-flex', gap: 4 }}>
              <button
                type="button"
                id="tip-curr-usd"
                className={`btn btn-xs ${tipCurrency === 'USD' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setTipCurrency('USD')}
              >
                $
              </button>
              <button
                type="button"
                id="tip-curr-bs"
                className={`btn btn-xs ${tipCurrency === 'BS' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setTipCurrency('BS')}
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
            onChange={(e) => setTipRaw(e.target.value)}
            placeholder={tipCurrency === 'USD' ? '$ 0.00' : '0.00 Bs'}
          />

          {tipComputed.tipUsd > 0 && (
            <span className="field-hint tabular">
              {formatUsd(tipComputed.tipUsd)} · {formatBs(tipComputed.tipBs)}
            </span>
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
        {mode === 'debt' && allowDebt ? (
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
            disabled={busy || (mode === 'mixed' && !mixedBalance.isBalanced)}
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
