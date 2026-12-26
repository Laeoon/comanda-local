import { useMemo, useState } from 'react';
import { BottomSheet } from './BottomSheet';
import { IconCheck } from './Icons';
import { PaymentCollector, type PendingReceiptUpload } from './PaymentCollector';
import type {
  ClosedTab,
  PaymentAllocation,
  PaymentChannelConfig,
  PaymentChannelId,
} from '../types.ts';
import { PAGO_MOVIL_CHANNEL_IDS } from '../types.ts';
import { formatBs, formatRate, formatUsd } from '../utils/format.ts';

interface EditClosedPaymentSheetProps {
  tab: ClosedTab | null;
  channels: PaymentChannelConfig[];
  onClose: () => void;
  onSave: (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ) => Promise<boolean> | boolean | void;
}

type EditMode = 'switch' | 'mixed';

interface EditClosedPaymentFormProps {
  tab: ClosedTab;
  channels: PaymentChannelConfig[];
  onSave: EditClosedPaymentSheetProps['onSave'];
  onDone: () => void;
}

function EditClosedPaymentForm({ tab, channels, onSave, onDone }: EditClosedPaymentFormProps) {
  const selectableChannels = useMemo(() => {
    const enabled = channels.filter((c) => c.enabled);
    const base = enabled.length > 0 ? [...enabled] : [...channels];
    const includedIds = new Set(base.map((c) => c.id));
    for (const p of tab.payments) {
      if (!includedIds.has(p.channelId)) {
        const match = channels.find((c) => c.id === p.channelId);
        if (match) {
          base.push(match);
          includedIds.add(match.id);
        }
      }
    }
    return base;
  }, [channels, tab.payments]);

  const channelMap = useMemo(
    () => new Map(selectableChannels.map((c) => [c.id, c])),
    [selectableChannels],
  );

  const [editMode, setEditMode] = useState<EditMode>('switch');
  const [submitting, setSubmitting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<PaymentChannelId[]>(() =>
    tab.payments.map((p) => p.channelId),
  );
  const [references, setReferences] = useState<string[]>(() =>
    tab.payments.map((p) => p.reference ?? ''),
  );
  const [tipChannelId, setTipChannelId] = useState<PaymentChannelId | undefined>(
    tab.tipChannelId,
  );

  const isSinglePayment = tab.payments.length === 1;
  const singleSelectedId = selectedIds[0];

  const handleSelectSingleChannel = (nextId: PaymentChannelId) => {
    const prevId = selectedIds[0];
    setSelectedIds([nextId]);
    if (tab.tipUsd > 0 && tipChannelId === prevId) {
      setTipChannelId(nextId);
    }
  };

  const handleChangeLineChannel = (index: number, nextId: PaymentChannelId) => {
    setSelectedIds((prev) => prev.map((id, i) => (i === index ? nextId : id)));
  };

  const handleChangeLineReference = (index: number, value: string) => {
    setReferences((prev) => prev.map((ref, i) => (i === index ? value : ref)));
  };

  const handleSaveSwitch = async () => {
    if (submitting) return;
    const updatedPayments: PaymentAllocation[] = tab.payments.map((p, idx) => {
      const nextId = selectedIds[idx] ?? p.channelId;
      const chosenChannel = channelMap.get(nextId) ?? channels.find((c) => c.id === nextId);
      const isPm = PAGO_MOVIL_CHANNEL_IDS.has(nextId);
      const trimmedRef = (references[idx] ?? '').trim();

      const nextAllocation: PaymentAllocation = {
        channelId: nextId,
        amountUsd: p.amountUsd,
        amountBs: p.amountBs,
        labelSnapshot: chosenChannel?.label ?? p.labelSnapshot,
      };
      if (p.receiptId) {
        nextAllocation.receiptId = p.receiptId;
      }
      if (isPm && trimmedRef) {
        nextAllocation.reference = trimmedRef;
      }
      return nextAllocation;
    });

    const nextTipChannel = tab.tipUsd > 0 ? tipChannelId : undefined;
    setSubmitting(true);
    try {
      const result = await onSave(tab.id, updatedPayments, tab.tipUsd, tab.tipBs, nextTipChannel, undefined);
      if (result !== false) {
        onDone();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="form-stack">
      <div className="card-elevated tabular" style={{ textAlign: 'center', padding: '14px 12px' }}>
        <div className="checkout-label">{tab.nombre}</div>
        <div style={{ fontSize: '1.75rem', fontWeight: 900, lineHeight: 1.15, marginTop: 3 }}>
          {formatUsd(tab.totalUsd)}
        </div>
        <div style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--lagoon-strong)', marginTop: 2 }}>
          {formatBs(tab.totalBs)}
        </div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 6 }}>
          BCV Bs <strong>{formatRate(tab.bcvRateSnapshot)}</strong>
        </div>
        <p style={{ margin: '8px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
          Solo cambia la forma de pago. No toca inventario ni el resto del cierre.
        </p>
      </div>

      <div className="segmented" role="tablist" aria-label="Modo de corrección">
        <button
          type="button"
          role="tab"
          id="edit-pay-mode-switch"
          aria-selected={editMode === 'switch'}
          className={`segmented-btn ${editMode === 'switch' ? 'active' : ''}`}
          onClick={() => setEditMode('switch')}
        >
          Cambiar canal
        </button>
        <button
          type="button"
          role="tab"
          id="edit-pay-mode-mixed"
          aria-selected={editMode === 'mixed'}
          className={`segmented-btn ${editMode === 'mixed' ? 'active' : ''}`}
          onClick={() => setEditMode('mixed')}
        >
          Pago mixto
        </button>
      </div>

      {editMode === 'switch' ? (
        <div className="form-stack" style={{ gap: 12 }}>
          {isSinglePayment ? (
            <>
              <div className="field-group">
                <span className="field-label">Canal de pago</span>
                <div className="payment-grid" role="radiogroup" aria-label="Canales de pago">
                  {selectableChannels.map((ch) => {
                    const selected = singleSelectedId === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        id={`edit-pay-channel-${ch.id}`}
                        className={`payment-option ${selected ? 'active' : ''}`}
                        onClick={() => handleSelectSingleChannel(ch.id)}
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

              {singleSelectedId && PAGO_MOVIL_CHANNEL_IDS.has(singleSelectedId) && (
                <div className="field-group">
                  <label className="field-label" htmlFor="edit-pay-ref-0">
                    Ref. (últimos 4–6 dígitos, opcional)
                  </label>
                  <input
                    id="edit-pay-ref-0"
                    type="text"
                    inputMode="numeric"
                    className="field-input tabular"
                    placeholder="Ej. 482910"
                    maxLength={24}
                    value={references[0] ?? ''}
                    onChange={(e) => handleChangeLineReference(0, e.target.value)}
                  />
                </div>
              )}
            </>
          ) : (
            <div className="form-stack" style={{ gap: 10 }}>
              {tab.payments.map((p, idx) => {
                const lineChannelId = selectedIds[idx] ?? p.channelId;
                const isPm = PAGO_MOVIL_CHANNEL_IDS.has(lineChannelId);
                return (
                  <div
                    key={`${tab.id}_edit_line_${idx}`}
                    className="card-elevated form-stack"
                    style={{ gap: 8, padding: 12 }}
                  >
                    <div className="tabular" style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                      Pago {idx + 1} · {formatUsd(p.amountUsd)} · {formatBs(p.amountBs)}
                    </div>
                    <div className="field-group">
                      <label className="field-label" htmlFor={`edit-pay-select-${idx}`}>
                        Canal
                      </label>
                      <select
                        id={`edit-pay-select-${idx}`}
                        className="field-input"
                        value={lineChannelId}
                        onChange={(e) =>
                          handleChangeLineChannel(idx, e.target.value as PaymentChannelId)
                        }
                      >
                        {selectableChannels.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.label} ({ch.nativeCurrency === 'USD' ? 'USD' : 'Bs'})
                          </option>
                        ))}
                      </select>
                    </div>
                    {isPm && (
                      <div className="field-group">
                        <label className="field-label" htmlFor={`edit-pay-ref-${idx}`}>
                          Ref. (últimos 4–6 dígitos, opcional)
                        </label>
                        <input
                          id={`edit-pay-ref-${idx}`}
                          type="text"
                          inputMode="numeric"
                          className="field-input tabular"
                          placeholder="Ej. 482910"
                          maxLength={24}
                          value={references[idx] ?? ''}
                          onChange={(e) => handleChangeLineReference(idx, e.target.value)}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab.tipUsd > 0 && (
            <div className="field-group">
              <label className="field-label" htmlFor="edit-pay-tip-channel">
                Canal de la propina ({formatUsd(tab.tipUsd)})
              </label>
              <select
                id="edit-pay-tip-channel"
                className="field-input"
                value={tipChannelId ?? selectableChannels[0]?.id ?? ''}
                onChange={(e) => setTipChannelId(e.target.value as PaymentChannelId)}
              >
                {selectableChannels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.label} ({ch.nativeCurrency === 'USD' ? 'USD' : 'Bs'})
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            id="btn-save-edit-payment"
            className="btn btn-primary btn-block"
            disabled={submitting}
            onClick={() => {
              void handleSaveSwitch();
            }}
          >
            <IconCheck size={18} />
            <span>{submitting ? 'Guardando…' : 'Guardar cambio'}</span>
          </button>
        </div>
      ) : (
        <PaymentCollector
          key={tab.id}
          channels={channels}
          totalUsd={tab.totalUsd}
          totalBs={tab.totalBs}
          bcvRate={tab.bcvRateSnapshot}
          allowDebt={false}
          busy={submitting}
          confirmPaidLabel="Guardar nuevo cobro"
          onConfirmPaid={async (payments, tipUsd, tipBs, nextTipChannelId, receiptUploads) => {
            if (submitting) return;
            setSubmitting(true);
            try {
              const result = await onSave(tab.id, payments, tipUsd, tipBs, nextTipChannelId, receiptUploads);
              if (result !== false) {
                onDone();
              }
            } finally {
              setSubmitting(false);
            }
          }}
        />
      )}
    </div>
  );
}

export function EditClosedPaymentSheet({
  tab,
  channels,
  onClose,
  onSave,
}: EditClosedPaymentSheetProps) {
  return (
    <BottomSheet
      open={Boolean(tab)}
      title={`Cambiar forma de pago · ${tab?.nombre ?? ''}`}
      onClose={onClose}
      id="edit-closed-payment-sheet"
    >
      {tab && (
        <EditClosedPaymentForm
          key={tab.id}
          tab={tab}
          channels={channels}
          onSave={onSave}
          onDone={onClose}
        />
      )}
    </BottomSheet>
  );
}
