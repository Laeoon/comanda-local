import { BottomSheet } from '../../components/BottomSheet';
import { EditClosedPaymentSheet } from '../../components/EditClosedPaymentSheet';
import { IconCheck, IconCopy, IconDownload, IconTrash } from '../../components/Icons';
import { PaymentCollector, type PendingReceiptUpload } from '../../components/PaymentCollector';
import { VoidDebtSheet } from '../../components/VoidDebtSheet';
import type {
  ClosedTab,
  PaymentAllocation,
  PaymentChannelConfig,
  PaymentChannelId,
  PaymentReceipt,
} from '../../types.ts';
import { formatBs, formatRate, formatTime, formatUsd } from '../../utils/format.ts';

interface CajaSheetsProps {
  paymentChannels: PaymentChannelConfig[];
  activeDayKey: string;
  selectedPeriod: 'current' | 'all' | string;
  visibleTabsCount: number;
  totalClosedTabsCount: number;
  canTurnOffStaff: boolean;
  activeOperationalStaffCount?: number;
  settlingDebtTab: ClosedTab | null;
  settlingBusy: boolean;
  onCloseSettleDebt: () => void;
  onSettleDebtSubmit: (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ) => Promise<void>;
  voidingDebtTab: ClosedTab | null;
  voidingBusy: boolean;
  onCloseVoidDebt: () => void;
  onConfirmVoidDebt: (tabId: string, reason: string, note: string) => Promise<boolean>;
  viewingReceipt: PaymentReceipt | null;
  onCloseReceipt: () => void;
  closeShiftOpen: boolean;
  onCloseShiftModal: () => void;
  onConfirmCloseShift: (turnOffStaff: boolean) => Promise<void>;
  clearSheetOpen: boolean;
  onCloseClearSheet: () => void;
  onExportBackup: () => void;
  onClearToday: (dayKey: string) => void;
  onClearAllHistory: () => void;
  editingPaymentTab: ClosedTab | null;
  onCloseEditPayment: () => void;
  onSaveEditPayment: (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ) => Promise<boolean>;
}

export function CajaSheets({
  paymentChannels,
  activeDayKey,
  selectedPeriod,
  visibleTabsCount,
  totalClosedTabsCount,
  canTurnOffStaff,
  activeOperationalStaffCount = 0,
  settlingDebtTab,
  settlingBusy,
  onCloseSettleDebt,
  onSettleDebtSubmit,
  voidingDebtTab,
  voidingBusy,
  onCloseVoidDebt,
  onConfirmVoidDebt,
  viewingReceipt,
  onCloseReceipt,
  closeShiftOpen,
  onCloseShiftModal,
  onConfirmCloseShift,
  clearSheetOpen,
  onCloseClearSheet,
  onExportBackup,
  onClearToday,
  onClearAllHistory,
  editingPaymentTab,
  onCloseEditPayment,
  onSaveEditPayment,
}: CajaSheetsProps) {
  return (
    <>
      {/* Void Debt Bottom Sheet (Admin only) */}
      <VoidDebtSheet
        tab={voidingDebtTab}
        busy={voidingBusy}
        onClose={onCloseVoidDebt}
        onConfirmVoid={onConfirmVoidDebt}
      />

      {/* Settle Debt Bottom Sheet */}
      <BottomSheet
        open={Boolean(settlingDebtTab)}
        title={`Liquidar deuda · ${settlingDebtTab?.nombre ?? ''}`}
        onClose={onCloseSettleDebt}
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
              onConfirmPaid={(payments, tipUsd, tipBs, tipChannelId, receiptUploads) => {
                void onSettleDebtSubmit(
                  settlingDebtTab.id,
                  payments,
                  tipUsd,
                  tipBs,
                  tipChannelId,
                  receiptUploads,
                );
              }}
            />
          </div>
        )}
      </BottomSheet>

      {/* Pago Móvil Receipt Photo Preview Sheet */}
      <BottomSheet
        open={Boolean(viewingReceipt)}
        title="Comprobante Pago Móvil"
        onClose={onCloseReceipt}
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
        onClose={onCloseShiftModal}
        id="close-shift-sheet"
      >
        <div className="form-stack">
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
            Marca este turno como cerrado, copia el cierre completo para WhatsApp y decide si deseas apagar el acceso <strong>En turno</strong> del equipo operativo hasta la próxima jornada.
          </p>
          {canTurnOffStaff && activeOperationalStaffCount > 0 && (
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => {
                void onConfirmCloseShift(true);
              }}
            >
              <IconCheck size={17} />
              <span>
                {`Cerrar turno, copiar y apagar equipo (${activeOperationalStaffCount} en turno)`}
              </span>
            </button>
          )}
          {canTurnOffStaff && activeOperationalStaffCount === 0 && (
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              El equipo operativo ya está fuera de turno.
            </p>
          )}
          <button
            type="button"
            className={`btn ${canTurnOffStaff && activeOperationalStaffCount > 0 ? 'btn-secondary' : 'btn-primary'} btn-block`}
            onClick={() => {
              void onConfirmCloseShift(false);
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
        onClose={onCloseClearSheet}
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
                onCloseClearSheet();
              }}
            >
              <IconTrash size={17} />
              <span>Borrar cobros de este turno ({visibleTabsCount})</span>
            </button>
          ) : (
            <button
              type="button"
              id="btn-confirm-clear-all"
              className="btn btn-danger-solid btn-block"
              onClick={() => {
                onClearAllHistory();
                onCloseClearSheet();
              }}
            >
              <IconTrash size={17} />
              <span>Borrar historial ({totalClosedTabsCount})</span>
            </button>
          )}
        </div>
      </BottomSheet>

      {/* Edit Payment Channel(s) on Closed Tab */}
      <EditClosedPaymentSheet
        tab={editingPaymentTab}
        channels={paymentChannels}
        onClose={onCloseEditPayment}
        onSave={onSaveEditPayment}
      />
    </>
  );
}
