import { useState } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { IconAlert } from '../../components/Icons';
import { PaymentCollector, type PendingReceiptUpload } from '../../components/PaymentCollector';
import type {
  InternalConsumptionCategory,
  OpenTab,
  PaymentAllocation,
  PaymentChannelConfig,
  PaymentChannelId,
} from '../../types.ts';
import { formatBs, formatRate, formatUsd, round2, usdToBs } from '../../utils/format.ts';
import type { SplitLineInfo } from './SplitTabForm';

interface ComandaCheckoutSheetProps {
  open: boolean;
  activeTab: OpenTab | null;
  confirmedLines: ReadonlyArray<SplitLineInfo>;
  draftLinesCount: number;
  draftUnits: number;
  stockWarningsCount: number;
  tabTotalUsd: number;
  tabTotalBs: number;
  bcvRate: number;
  paymentChannels: PaymentChannelConfig[];
  onClose: () => void;
  onCommitDraftRound: (tabId: string) => void;
  onDiscardDraft: (tabId: string) => void;
  onCloseTabPaid: (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ) => Promise<boolean> | boolean | void;
  onCloseTabAsDebt: (tabId: string, debtNote: string) => Promise<boolean> | boolean | void;
  allowInternalCourtesy?: boolean;
  onCloseTabAsInternalCourtesy?: (
    tabId: string,
    category: InternalConsumptionCategory,
    note: string,
  ) => Promise<boolean> | boolean | void;
  onPartialPayTab?: (
    tabId: string,
    moves: ReadonlyArray<{ lineKey: string; quantity: number }>,
    payerName: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ) => Promise<boolean> | boolean | void;
}

interface ComandaCheckoutBodyProps {
  activeTab: OpenTab;
  confirmedLines: ReadonlyArray<SplitLineInfo>;
  draftLinesCount: number;
  draftUnits: number;
  stockWarningsCount: number;
  tabTotalUsd: number;
  tabTotalBs: number;
  bcvRate: number;
  paymentChannels: PaymentChannelConfig[];
  onClose: () => void;
  onCommitDraftRound: (tabId: string) => void;
  onDiscardDraft: (tabId: string) => void;
  onCloseTabPaid: ComandaCheckoutSheetProps['onCloseTabPaid'];
  onCloseTabAsDebt: ComandaCheckoutSheetProps['onCloseTabAsDebt'];
  allowInternalCourtesy?: boolean;
  onCloseTabAsInternalCourtesy?: ComandaCheckoutSheetProps['onCloseTabAsInternalCourtesy'];
  onPartialPayTab?: ComandaCheckoutSheetProps['onPartialPayTab'];
}

function ComandaCheckoutBody({
  activeTab,
  confirmedLines,
  draftLinesCount,
  draftUnits,
  stockWarningsCount,
  tabTotalUsd,
  tabTotalBs,
  bcvRate,
  paymentChannels,
  onClose,
  onCommitDraftRound,
  onDiscardDraft,
  onCloseTabPaid,
  onCloseTabAsDebt,
  allowInternalCourtesy = false,
  onCloseTabAsInternalCourtesy,
  onPartialPayTab,
}: ComandaCheckoutBodyProps) {
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutMode, setCheckoutMode] = useState<'full' | 'partial'>('full');
  const [partialMap, setPartialMap] = useState<Record<string, number>>({});
  const [partialPayer, setPartialPayer] = useState('');

  const totalConfirmedUnits = confirmedLines.reduce((sum, l) => sum + l.cantidad, 0);
  let partialUnits = 0;
  let partialItemsUsd = 0;
  const partialMoves: Array<{ lineKey: string; quantity: number }> = [];
  for (const line of confirmedLines) {
    const q = Math.min(line.cantidad, Math.max(0, partialMap[line.lineKey] ?? 0));
    if (q > 0) {
      partialUnits += q;
      partialItemsUsd = round2(partialItemsUsd + round2(line.unitUsd * q));
      partialMoves.push({ lineKey: line.lineKey, quantity: q });
    }
  }
  const partialIsAll = partialUnits > 0 && partialUnits === totalConfirmedUnits;
  const partialDeliveryFee =
    partialIsAll && activeTab.serviceType === 'delivery'
      ? round2(Math.max(0, activeTab.deliveryFeeUsd ?? 0))
      : 0;
  const partialTotalUsd = round2(partialItemsUsd + partialDeliveryFee);
  const partialTotalBs = usdToBs(partialTotalUsd, bcvRate);
  const remainingUnits = Math.max(0, totalConfirmedUnits - partialUnits);

  return (
    <div className="form-stack">
      {onPartialPayTab && confirmedLines.length > 0 && (
        <div className="segmented" role="tablist" aria-label="Tipo de cobro">
          <button
            type="button"
            role="tab"
            id="checkout-mode-full"
            aria-selected={checkoutMode === 'full'}
            className={`segmented-btn ${checkoutMode === 'full' ? 'active' : ''}`}
            onClick={() => setCheckoutMode('full')}
          >
            Cuenta completa
          </button>
          <button
            type="button"
            role="tab"
            id="checkout-mode-partial"
            aria-selected={checkoutMode === 'partial'}
            className={`segmented-btn ${checkoutMode === 'partial' ? 'active' : ''}`}
            onClick={() => setCheckoutMode('partial')}
          >
            Cobro parcial
          </button>
        </div>
      )}

      {draftLinesCount > 0 && (
        <div className="banner warn" style={{ flexDirection: 'column', gap: 8 }}>
          <span>
            Hay <strong>{draftUnits} uds</strong> en nueva ronda sin confirmar.
          </span>
          <div style={{ display: 'flex', gap: 8, width: '100%' }}>
            <button
              type="button"
              className="btn btn-xs btn-primary"
              onClick={() => onCommitDraftRound(activeTab.id)}
            >
              Sumar a cuenta
            </button>
            <button
              type="button"
              className="btn btn-xs btn-secondary"
              onClick={() => onDiscardDraft(activeTab.id)}
            >
              Descartar ronda
            </button>
          </div>
        </div>
      )}

      {checkoutMode === 'partial' && onPartialPayTab ? (
        <>
          <div className="field-group">
            <label className="field-label" htmlFor="partial-payer-input">
              Quién paga (opcional)
            </label>
            <input
              id="partial-payer-input"
              type="text"
              className="field-input"
              value={partialPayer}
              onChange={(e) => setPartialPayer(e.target.value)}
              placeholder="Ej. Carlos, Silla 2"
              maxLength={24}
            />
          </div>

          <div className="field-group">
            <span className="field-label">Elige lo que se va a pagar ahora</span>
            <div className="order-lines" style={{ gap: 7 }}>
              {confirmedLines.map((line) => {
                const qty = Math.min(line.cantidad, Math.max(0, partialMap[line.lineKey] ?? 0));
                const modParts = [
                  line.mixerLabel ? `Con ${line.mixerLabel}` : '',
                  line.removed && line.removed.length > 0 ? `Sin ${line.removed.join(', ')}` : '',
                  line.extras && line.extras.length > 0
                    ? `+ ${line.extras.map((e) => e.label).join(', ')}`
                    : '',
                  line.note ? line.note : '',
                ].filter(Boolean);
                return (
                  <div
                    key={line.lineKey}
                    id={`partial-row-${line.lineKey}`}
                    className={`split-item-row ${qty > 0 ? 'selected' : ''}`}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: '0.88rem', fontWeight: 700 }}>{line.nombre}</div>
                      {modParts.length > 0 && (
                        <div style={{ fontSize: '0.72rem', color: 'var(--accent-strong)', marginTop: 1 }}>
                          {modParts.join(' · ')}
                        </div>
                      )}
                      <div className="tabular" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        En cuenta: {line.cantidad} · {formatUsd(line.unitUsd)} c/u
                      </div>
                    </div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <div className="qty-stepper">
                        <button
                          type="button"
                          id={`partial-minus-${line.lineKey}`}
                          className="qty-btn"
                          style={{ width: 34, height: 34 }}
                          onClick={() =>
                            setPartialMap((prev) => ({
                              ...prev,
                              [line.lineKey]: Math.max(0, qty - 1),
                            }))
                          }
                          aria-label={`Restar ${line.nombre} del cobro parcial`}
                        >
                          −
                        </button>
                        <span className="qty-value tabular" id={`partial-val-${line.lineKey}`}>
                          {qty}
                        </span>
                        <button
                          type="button"
                          id={`partial-plus-${line.lineKey}`}
                          className="qty-btn plus"
                          style={{ width: 34, height: 34 }}
                          onClick={() =>
                            setPartialMap((prev) => ({
                              ...prev,
                              [line.lineKey]: Math.min(line.cantidad, qty + 1),
                            }))
                          }
                          aria-label={`Sumar ${line.nombre} al cobro parcial`}
                        >
                          +
                        </button>
                      </div>
                      <button
                        type="button"
                        id={`partial-all-${line.lineKey}`}
                        className="btn btn-xs btn-ghost"
                        onClick={() =>
                          setPartialMap((prev) => ({
                            ...prev,
                            [line.lineKey]: qty === line.cantidad ? 0 : line.cantidad,
                          }))
                        }
                      >
                        {qty === line.cantidad ? '0' : 'Todo'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div
            className="card-elevated tabular"
            style={{ textAlign: 'center', padding: '12px' }}
            id="partial-summary-box"
          >
            <div className="checkout-label">Total a cobrar ahora</div>
            <div style={{ fontSize: '1.75rem', fontWeight: 900, lineHeight: 1.15, marginTop: 2 }}>
              {formatUsd(partialTotalUsd)}
            </div>
            <div style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--lagoon-strong)', marginTop: 2 }}>
              {formatBs(partialTotalBs)}
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 5 }}>
              {partialUnits === 0
                ? 'Selecciona al menos 1 producto para cobrar.'
                : partialIsAll
                  ? 'Se seleccionó toda la cuenta: cerrará la mesa completa.'
                  : `${partialUnits} uds ahora · quedan ${remainingUnits} uds abiertas en ${activeTab.nombre}`}
            </div>
          </div>

          {partialUnits > 0 && (
            <PaymentCollector
              key={`partial-${activeTab.id}-${partialTotalUsd}-${bcvRate}`}
              channels={paymentChannels}
              totalUsd={partialTotalUsd}
              totalBs={partialTotalBs}
              bcvRate={bcvRate}
              allowDebt={false}
              busy={checkoutBusy}
              confirmPaidLabel={
                partialIsAll ? 'Cobrar y cerrar cuenta' : 'Confirmar cobro parcial'
              }
              onConfirmPaid={async (payments, tipUsd, tipBs, tipChannelId, receiptUploads) => {
                if (checkoutBusy) return;
                setCheckoutBusy(true);
                try {
                  const ok = await onPartialPayTab(
                    activeTab.id,
                    partialMoves,
                    partialPayer.trim(),
                    payments,
                    tipUsd,
                    tipBs,
                    tipChannelId,
                    receiptUploads,
                  );
                  if (ok !== false) {
                    onClose();
                  }
                } finally {
                  setCheckoutBusy(false);
                }
              }}
            />
          )}
        </>
      ) : (
        <>
          <div className="card-elevated tabular" style={{ textAlign: 'center', padding: '12px' }}>
            <div className="checkout-label">Total</div>
            <div style={{ fontSize: '1.9rem', fontWeight: 900, lineHeight: 1.15, marginTop: 2 }}>
              {formatUsd(tabTotalUsd)}
            </div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--lagoon-strong)', marginTop: 2 }}>
              {formatBs(tabTotalBs)}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 5 }}>
              Tasa BCV: <strong>Bs {formatRate(bcvRate)}</strong> ·{' '}
              {totalConfirmedUnits} uds
            </div>
          </div>

          {stockWarningsCount > 0 && (
            <div className="banner warn">
              <IconAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>Algunos productos superan el stock disponible.</span>
            </div>
          )}

          <PaymentCollector
            key={`${activeTab.id}-${tabTotalUsd}-${bcvRate}`}
            channels={paymentChannels}
            totalUsd={tabTotalUsd}
            totalBs={tabTotalBs}
            bcvRate={bcvRate}
            allowDebt
            allowInternalCourtesy={allowInternalCourtesy && Boolean(onCloseTabAsInternalCourtesy)}
            defaultMode={activeTab.kind === 'interno' ? 'courtesy' : 'single'}
            busy={checkoutBusy}
            confirmPaidLabel="Confirmar cobro"
            onConfirmPaid={async (payments, tipUsd, tipBs, tipChannelId, receiptUploads) => {
              if (checkoutBusy) return;
              setCheckoutBusy(true);
              try {
                const ok = await onCloseTabPaid(
                  activeTab.id,
                  payments,
                  tipUsd,
                  tipBs,
                  tipChannelId,
                  receiptUploads,
                );
                if (ok !== false) {
                  onClose();
                }
              } finally {
                setCheckoutBusy(false);
              }
            }}
            onConfirmDebt={async (debtNote) => {
              if (checkoutBusy) return;
              setCheckoutBusy(true);
              try {
                const ok = await onCloseTabAsDebt(activeTab.id, debtNote);
                if (ok !== false) {
                  onClose();
                }
              } finally {
                setCheckoutBusy(false);
              }
            }}
            onConfirmInternalCourtesy={
              onCloseTabAsInternalCourtesy
                ? async (category, note) => {
                    if (checkoutBusy) return;
                    setCheckoutBusy(true);
                    try {
                      const ok = await onCloseTabAsInternalCourtesy(
                        activeTab.id,
                        category,
                        note,
                      );
                      if (ok !== false) {
                        onClose();
                      }
                    } finally {
                      setCheckoutBusy(false);
                    }
                  }
                : undefined
            }
          />
        </>
      )}
    </div>
  );
}

export function ComandaCheckoutSheet({
  open,
  activeTab,
  confirmedLines,
  draftLinesCount,
  draftUnits,
  stockWarningsCount,
  tabTotalUsd,
  tabTotalBs,
  bcvRate,
  paymentChannels,
  onClose,
  onCommitDraftRound,
  onDiscardDraft,
  onCloseTabPaid,
  onCloseTabAsDebt,
  allowInternalCourtesy = false,
  onCloseTabAsInternalCourtesy,
  onPartialPayTab,
}: ComandaCheckoutSheetProps) {
  return (
    <BottomSheet
      open={open}
      title={`Cobrar · ${activeTab?.nombre ?? ''}`}
      onClose={onClose}
      id="checkout-sheet"
      variant="drawer"
    >
      {open && activeTab && (
        <ComandaCheckoutBody
          key={activeTab.id}
          activeTab={activeTab}
          confirmedLines={confirmedLines}
          draftLinesCount={draftLinesCount}
          draftUnits={draftUnits}
          stockWarningsCount={stockWarningsCount}
          tabTotalUsd={tabTotalUsd}
          tabTotalBs={tabTotalBs}
          bcvRate={bcvRate}
          paymentChannels={paymentChannels}
          onClose={onClose}
          onCommitDraftRound={onCommitDraftRound}
          onDiscardDraft={onDiscardDraft}
          onCloseTabPaid={onCloseTabPaid}
          onCloseTabAsDebt={onCloseTabAsDebt}
          allowInternalCourtesy={allowInternalCourtesy}
          onCloseTabAsInternalCourtesy={onCloseTabAsInternalCourtesy}
          onPartialPayTab={onPartialPayTab}
        />
      )}
    </BottomSheet>
  );
}
