import { useMemo, useState } from 'react';
import { AccountCombobox } from '../components/AccountCombobox';
import { BottomSheet } from '../components/BottomSheet';
import { EditClosedPaymentSheet } from '../components/EditClosedPaymentSheet';
import { IconCheck, IconCopy, IconEdit, IconPlus, IconTrash } from '../components/Icons';
import { PaymentCollector, type PendingReceiptUpload } from '../components/PaymentCollector';
import { SearchInput } from '../components/SearchInput';
import { ToboDeliverySheet } from '../components/ToboDeliverySheet';
import { VoidDebtSheet } from '../components/VoidDebtSheet';
import { formatWhatsAppTabText } from '../data/accounting.ts';
import { computeOptionPriceDeltaUsd } from '../data/options.ts';
import type {
  ClosedTab,
  OpenTab,
  OrderKind,
  PaymentAllocation,
  PaymentChannelConfig,
  PaymentChannelId,
  PendingToboRecord,
  Product,
  StockItem,
  ToboRoundBeer,
} from '../types.ts';
import { copyPlainText } from '../utils/clipboard.ts';
import {
  displayBs,
  displayUsd,
  isScopeVisible,
  type AmountVisibilityMode,
} from '../utils/privacy.ts';
import {
  formatBs,
  formatDayLabel,
  formatRate,
  formatTime,
  formatUsd,
  getChannelLabel,
  normalizeText,
  round2,
  usdToBs,
} from '../utils/format.ts';

interface MesasViewProps {
  businessName: string;
  currentShiftDayKey: string;
  products: Product[];
  stockItems?: StockItem[];
  pendingTobos?: PendingToboRecord[];
  openTabs: OpenTab[];
  closedTabs: ClosedTab[];
  bcvRate: number;
  paymentChannels: PaymentChannelConfig[];
  canCharge?: boolean;
  onDeliverPendingToboRound?: (toboId: string, beers: ToboRoundBeer[]) => void;
  amountVisibility?: AmountVisibilityMode;
  onChangeAmountVisibility?: (mode: AmountVisibilityMode) => void;
  onOpenTabInComanda: (tabId: string) => void;
  onCreateTabAndOpen: (nombre: string, options?: { kind?: OrderKind }) => void;
  onOpenDetailedSale: () => void;
  onNotify: (message: string, tone?: 'success' | 'warn' | 'danger' | 'neutral') => void;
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
  statusFilter?: MesasStatusFilter;
  onChangeStatusFilter?: (next: MesasStatusFilter) => void;
}

export type MesasStatusFilter = 'all' | 'open' | 'paid' | 'detailed';

const QUICK_TAB_PRESETS = [
  'Mesa 1',
  'Mesa 2',
  'Mesa 3',
  'Mesa 4',
  'Barra',
  'Detallado',
  'Consumo Jefe',
  'Cortesía',
  'Para llevar',
];

function isDetailedRecord(record: { kind?: string; nombre: string }): boolean {
  return record.kind === 'detallado' || normalizeText(record.nombre).startsWith('detallado');
}

export function MesasView({
  businessName,
  currentShiftDayKey,
  products,
  stockItems = [],
  pendingTobos = [],
  openTabs,
  closedTabs,
  bcvRate,
  paymentChannels,
  canCharge = true,
  onDeliverPendingToboRound,
  amountVisibility = 'hidden',
  onChangeAmountVisibility,
  onOpenTabInComanda,
  onCreateTabAndOpen,
  onOpenDetailedSale,
  onNotify,
  onSettleDebt,
  canVoidDebt = false,
  onVoidDebt,
  canEditClosedPayment = false,
  onUpdateClosedTabPayments,
  statusFilter,
  onChangeStatusFilter,
}: MesasViewProps) {
  const [mesasSection, setMesasSection] = useState<'turno' | 'deudas'>('turno');
  const [debtQuery, setDebtQuery] = useState('');
  const [localFilter, setLocalFilter] = useState<MesasStatusFilter>('open');
  const filter = statusFilter ?? localFilter;
  const setFilter = onChangeStatusFilter ?? setLocalFilter;
  const [newTabOpen, setNewTabOpen] = useState(false);
  const [newTabName, setNewTabName] = useState('');
  const [newTabInternal, setNewTabInternal] = useState(false);
  const [expandedPaidId, setExpandedPaidId] = useState<string | null>(null);
  const [settlingDebtTab, setSettlingDebtTab] = useState<ClosedTab | null>(null);
  const [settlingBusy, setSettlingBusy] = useState(false);
  const [voidingDebtTab, setVoidingDebtTab] = useState<ClosedTab | null>(null);
  const [voidingBusy, setVoidingBusy] = useState(false);
  const [editingPaymentTab, setEditingPaymentTab] = useState<ClosedTab | null>(null);
  const [deliveringPendingTobo, setDeliveringPendingTobo] = useState<PendingToboRecord | null>(null);

  const activePendingTobos = useMemo(
    () => pendingTobos.filter((t) => t.status === 'pending' && t.deliveredUnits < t.totalUnits),
    [pendingTobos],
  );

  const showRevenue = isScopeVisible(amountVisibility, 'aggregate_revenue');
  const showOpenOperational = isScopeVisible(amountVisibility, 'operational_cash_fund');
  const showDebt = isScopeVisible(amountVisibility, 'operational_debt');

  const todayKey = currentShiftDayKey;

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const openCards = useMemo(() => {
    return openTabs.map((tab) => {
      let totalUsd = 0;
      let units = 0;
      for (const item of tab.items) {
        const live = productMap.get(item.productId);
        const extrasSum = (item.extras ?? []).reduce((s, e) => s + e.priceUsd, 0);
        const optionsDelta = computeOptionPriceDeltaUsd(item.selectedOptions);
        const unitUsd = live ? round2(live.precioUsd + extrasSum + optionsDelta) : item.precioUsd;
        totalUsd = round2(totalUsd + round2(unitUsd * item.cantidad));
        units += item.cantidad;
      }
      if (tab.serviceType === 'delivery' && tab.deliveryFeeUsd) {
        totalUsd = round2(totalUsd + tab.deliveryFeeUsd);
      }
      const draftUnits = (tab.draftItems ?? []).reduce((sum, i) => sum + i.cantidad, 0);
      return {
        tab,
        units,
        draftUnits,
        totalUsd,
        totalBs: usdToBs(totalUsd, bcvRate),
        isDetailed: isDetailedRecord(tab),
      };
    });
  }, [openTabs, productMap, bcvRate]);

  // All pending debts remain visible until settled; paid tabs show today's shift
  const debtTabs = useMemo(
    () =>
      closedTabs
        .filter((t) => t.status === 'debt')
        .sort((a, b) => new Date(b.closedAt).getTime() - new Date(a.closedAt).getTime()),
    [closedTabs],
  );

  const paidTodayTabs = useMemo(
    () =>
      closedTabs
        .filter((t) => t.status === 'paid' && t.dayKey === todayKey)
        .sort((a, b) => new Date(b.closedAt).getTime() - new Date(a.closedAt).getTime()),
    [closedTabs, todayKey],
  );

  const detailedCount = useMemo(() => {
    return (
      openCards.filter((c) => c.isDetailed).length +
      paidTodayTabs.filter((t) => isDetailedRecord(t)).length
    );
  }, [openCards, paidTodayTabs]);

  const filteredDebtList = useMemo(() => {
    const q = normalizeText(debtQuery);
    if (!q) return debtTabs;
    return debtTabs.filter((d) => {
      if (normalizeText(d.nombre).includes(q)) return true;
      if (d.debtNote && normalizeText(d.debtNote).includes(q)) return true;
      return d.items.some((i) => normalizeText(i.nombre).includes(q));
    });
  }, [debtTabs, debtQuery]);

  const totals = useMemo(() => {
    const openUsd = round2(openCards.reduce((s, c) => s + c.totalUsd, 0));
    const openBs = round2(openCards.reduce((s, c) => s + c.totalBs, 0));
    const debtTodayTabs = debtTabs.filter((t) => t.dayKey === todayKey);
    const debtTodayUsd = round2(debtTodayTabs.reduce((s, t) => s + t.totalUsd, 0));
    const debtTodayBs = round2(debtTodayTabs.reduce((s, t) => s + t.totalBs, 0));
    const debtAllUsd = round2(debtTabs.reduce((s, t) => s + t.totalUsd, 0));
    const debtAllBs = round2(debtTabs.reduce((s, t) => s + t.totalBs, 0));
    const paidUsd = round2(paidTodayTabs.reduce((s, t) => s + t.totalUsd, 0));
    const paidBs = round2(paidTodayTabs.reduce((s, t) => s + t.totalBs, 0));
    return {
      openUsd,
      openBs,
      debtUsd: debtAllUsd,
      debtBs: debtAllBs,
      paidUsd,
      paidBs,
      // Total del turno reflects only today's shift accounts (not prior-day debts)
      grandUsd: round2(openUsd + debtTodayUsd + paidUsd),
      grandBs: round2(openBs + debtTodayBs + paidBs),
      totalCount: openCards.length + paidTodayTabs.length,
    };
  }, [openCards, debtTabs, paidTodayTabs, todayKey]);

  const handleOpenNewTab = () => {
    const existingNames = new Set(openTabs.map((t) => normalizeText(t.nombre)));
    let suggested = 'Mesa 1';
    for (let i = 1; i <= 30; i += 1) {
      const candidate = `Mesa ${i}`;
      if (!existingNames.has(normalizeText(candidate))) {
        suggested = candidate;
        break;
      }
    }
    setNewTabName(suggested);
    setNewTabInternal(false);
    setNewTabOpen(true);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTabName.trim();
    if (!cleaned) return;
    const isInternal =
      newTabInternal ||
      normalizeText(cleaned).includes('consumo jefe') ||
      normalizeText(cleaned).includes('cortesia');
    onCreateTabAndOpen(cleaned, isInternal ? { kind: 'interno' } : undefined);
    setNewTabOpen(false);
    setNewTabName('');
    setNewTabInternal(false);
  };

  const anyModalOpen = Boolean(
    newTabOpen || settlingDebtTab || voidingDebtTab || editingPaymentTab || deliveringPendingTobo,
  );

  const filteredOpenCards = useMemo(
    () =>
      filter === 'detailed'
        ? openCards.filter((c) => c.isDetailed)
        : filter === 'all' || filter === 'open'
          ? openCards
          : [],
    [filter, openCards],
  );

  const filteredPaidTabs = useMemo(
    () =>
      filter === 'detailed'
        ? paidTodayTabs.filter((t) => isDetailedRecord(t))
        : filter === 'all' || filter === 'paid'
          ? paidTodayTabs
          : [],
    [filter, paidTodayTabs],
  );

  const visibleCount = filteredOpenCards.length + filteredPaidTabs.length;

  return (
    <div className="view-section">
      <div className="section-header mesas-top-header">
        <h2 className="section-title">Mesas</h2>
        {/* Section Switcher: Today's Shift Tables | Pending Debts */}
        <div className="segmented mesas-segmented" role="tablist" aria-label="Secciones de mesas">
          <button
            type="button"
            role="tab"
            id="mesas-section-turno"
            aria-selected={mesasSection === 'turno'}
            className={`segmented-btn ${mesasSection === 'turno' ? 'active' : ''}`}
            onClick={() => setMesasSection('turno')}
          >
            Mesas del turno ({totals.totalCount})
          </button>
          <button
            type="button"
            role="tab"
            id="mesas-section-deudas"
            aria-selected={mesasSection === 'deudas'}
            className={`segmented-btn ${mesasSection === 'deudas' ? 'active' : ''}`}
            onClick={() => setMesasSection('deudas')}
          >
            Deudas
            {debtTabs.length > 0 && (
              <span
                className="status-pill debt tabular"
                style={{ marginLeft: 6, fontSize: '0.7rem', padding: '1px 6px' }}
              >
                {debtTabs.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Unified Action Toolbar: Search-to-Create + Primary + Nueva + Subtle Detallado + Open Tabs Pill Rail */}
      {mesasSection === 'turno' && (
        <section className="unified-accounts-toolbar" aria-label="Acciones rápidas de cuentas">
          <div className="unified-toolbar-main">
            <div className="unified-combobox-wrap">
              <AccountCombobox
                id="mesas-account-search"
                openTabs={openTabs}
                onSelectTab={onOpenTabInComanda}
                onCreateTab={onCreateTabAndOpen}
                autoFocusDesktop={mesasSection === 'turno' && !anyModalOpen}
                captureTypingOnDesktop={mesasSection === 'turno' && !anyModalOpen}
                placeholder="Buscar o crear cuenta…"
                ariaLabel="Buscar o crear cuenta"
              />
            </div>
            <div className="unified-toolbar-actions">
              {canCharge && (
                <button
                  type="button"
                  id="btn-mesas-detallado"
                  className="tab-subtle-btn"
                  onClick={onOpenDetailedSale}
                  title="Venta rápida al detallado"
                >
                  <span>Detallado</span>
                </button>
              )}
              <button
                type="button"
                id="btn-mesas-new"
                className="btn btn-primary btn-sm tab-new-btn"
                onClick={handleOpenNewTab}
              >
                <IconPlus size={17} />
                <span>Nueva</span>
              </button>
            </div>
          </div>

          {openCards.length > 0 && (
            <div className="tabs-scroll unified-pill-rail" role="list" aria-label="Acceso rápido a cuentas abiertas">
              {openCards.map(({ tab, units, draftUnits }) => (
                <button
                  key={tab.id}
                  type="button"
                  id={`mesas-rail-${tab.id}`}
                  className="tab-pill"
                  onClick={() => onOpenTabInComanda(tab.id)}
                >
                  <span>{tab.nombre}</span>
                  <span className="tab-pill-count tabular">{units}</span>
                  {draftUnits > 0 && (
                    <span className="tab-pill-draft tabular">+{draftUnits}</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {mesasSection === 'turno' && activePendingTobos.length > 0 && (
        <section className="card form-stack" id="mesas-pending-tobos" style={{ gap: 8 }}>
          <strong style={{ fontSize: '0.88rem', color: 'var(--accent-strong)' }}>
            Tobos pagados pendientes de entregar ({activePendingTobos.length})
          </strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {activePendingTobos.map((pt) => (
              <div
                key={pt.id}
                className="card-elevated"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 10px',
                }}
              >
                <div>
                  <strong style={{ fontSize: '0.86rem' }}>{pt.tabName}</strong>
                  <div className="tabular" style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                    {pt.deliveredUnits}/{pt.totalUnits} entregadas
                  </div>
                </div>
                {onDeliverPendingToboRound && (
                  <button
                    type="button"
                    className="btn btn-xs btn-lagoon"
                    onClick={() => setDeliveringPendingTobo(pt)}
                  >
                    + Tanda
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {mesasSection === 'deudas' ? (
        <section className="form-stack" id="mesas-deudas-panel" aria-label="Deudas pendientes">
          <div className="card-elevated tabular" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                Deudas pendientes ({debtTabs.length})
              </div>
              <div
                className={!showDebt ? 'masked-value' : ''}
                style={{ fontSize: '1.2rem', fontWeight: 900, color: 'var(--accent-strong)', marginTop: 2 }}
              >
                {displayUsd(totals.debtUsd, showDebt)}
              </div>
              <div
                className={!showDebt ? 'masked-value' : ''}
                style={{ fontSize: '0.8rem', color: 'var(--lagoon-strong)', fontWeight: 700 }}
              >
                {displayBs(totals.debtBs, showDebt)}
              </div>
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', maxWidth: 220 }}>
              Separadas de la vista principal para mantener limpio el turno del día.
            </div>
          </div>

          {debtTabs.length > 0 && (
            <SearchInput
              id="mesas-deudas-search"
              value={debtQuery}
              onChange={setDebtQuery}
              placeholder="Buscar deuda por cliente, nota o producto..."
            />
          )}

          {debtTabs.length === 0 ? (
            <div className="empty-state">
              <h3 className="empty-state-title">Sin deudas pendientes</h3>
            </div>
          ) : filteredDebtList.length === 0 ? (
            <div className="empty-state">
              <h3 className="empty-state-title">Sin deudas con esa búsqueda</h3>
            </div>
          ) : (
            <div className="mesas-cards-grid" id="mesas-deudas-list">
              {filteredDebtList.map((debt) => (
                <article
                  key={debt.id}
                  id={`mesa-card-debt-${debt.id}`}
                  className="mesa-card is-debt"
                >
                  <div className="mesa-card-top">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.98rem' }}>{debt.nombre}</strong>
                        <span className="status-pill debt">Deuda</span>
                        {isDetailedRecord(debt) && (
                          <span className="status-pill neutral">Detallado</span>
                        )}
                      </div>
                      <div
                        className="tabular"
                        style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 3 }}
                      >
                        {formatDayLabel(debt.dayKey)} · {formatTime(debt.closedAt)}
                        {debt.debtNote ? ` · ${debt.debtNote}` : ''}
                      </div>
                    </div>
                    <div className="tabular" style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div
                        className={!showDebt ? 'masked-value' : ''}
                        style={{ fontSize: '1.05rem', fontWeight: 900, color: 'var(--accent-strong)' }}
                      >
                        {displayUsd(debt.totalUsd, showDebt)}
                      </div>
                      <div
                        className={!showDebt ? 'masked-value' : ''}
                        style={{ fontSize: '0.77rem', color: 'var(--lagoon-strong)', fontWeight: 700 }}
                      >
                        {displayBs(debt.totalBs, showDebt)}
                      </div>
                    </div>
                  </div>
                  <div className="mesa-card-items">
                    {debt.items.map((i) => `${i.cantidad}× ${i.nombre}`).join(' · ')}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {canCharge && (
                      <button
                        type="button"
                        id={`mesa-settle-debt-${debt.id}`}
                        className="btn btn-sm btn-primary"
                        style={{ flex: 1, minWidth: 140 }}
                        onClick={() => setSettlingDebtTab(debt)}
                      >
                        <IconCheck size={16} />
                        <span>Cobrar deuda</span>
                      </button>
                    )}
                    {canVoidDebt && onVoidDebt && (
                      <button
                        type="button"
                        id={`mesa-void-debt-${debt.id}`}
                        className="btn btn-sm btn-ghost"
                        style={{ color: 'var(--danger-text)', padding: '0 10px', flexShrink: 0 }}
                        onClick={() => setVoidingDebtTab(debt)}
                        aria-label={`Anular deuda de ${debt.nombre}`}
                        title="Dar de baja sin impacto en Caja"
                      >
                        <IconTrash size={15} />
                        <span>Anular</span>
                      </button>
                    )}
                    <button
                      type="button"
                      id={`mesa-copy-debt-${debt.id}`}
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
      ) : (
        <>
      {/* Overview Summary in $ (with Bs reference) */}
      <section className="overview-summary-card" id="mesas-overview-summary" aria-label="Resumen de mesas">
        <div className="overview-hero-row" style={{ alignItems: 'flex-start', gap: 10 }}>
          <div>
            <div className="checkout-label">Total del turno</div>
            <div
              className={`overview-hero-usd ${!showRevenue ? 'masked-value' : ''}`}
              id="overview-grand-usd"
            >
              {displayUsd(totals.grandUsd, showRevenue)}
            </div>
          </div>
          <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
            <div className={`overview-hero-bs ${!showRevenue ? 'masked-value' : ''}`}>
              {displayBs(totals.grandBs, showRevenue)}
            </div>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              {formatDayLabel(todayKey)}
            </div>
          </div>
        </div>

        {onChangeAmountVisibility && (
          <div className="privacy-inline-pills" role="group" aria-label="Visibilidad de montos en mesas">
            {(
              [
                { id: 'hidden', label: '**' },
                { id: 'partial', label: 'Parcial' },
                { id: 'full', label: 'Completa' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                id={`mesas-visibility-${opt.id}`}
                aria-pressed={amountVisibility === opt.id}
                className={`privacy-inline-btn ${amountVisibility === opt.id ? 'active' : ''}`}
                onClick={() => onChangeAmountVisibility(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <div className="overview-kpi-grid">
          <div className="overview-kpi-box" id="overview-kpi-open">
            <span className="overview-kpi-label">Abiertas</span>
            <span
              className={`overview-kpi-val ${!showOpenOperational ? 'masked-value' : ''}`}
              style={{ color: 'var(--lagoon-strong)' }}
            >
              {displayUsd(totals.openUsd, showOpenOperational)}
            </span>
            <span className="overview-kpi-sub">{openCards.length} cuentas</span>
          </div>

          <div className="overview-kpi-box" id="overview-kpi-paid">
            <span className="overview-kpi-label">Pagas</span>
            <span className={`overview-kpi-val ${!showRevenue ? 'masked-value' : ''}`}>
              {displayUsd(totals.paidUsd, showRevenue)}
            </span>
            <span className="overview-kpi-sub">{paidTodayTabs.length} hoy</span>
          </div>

          <button
            type="button"
            className="overview-kpi-box is-action"
            id="overview-kpi-debt"
            onClick={() => setMesasSection('deudas')}
            title="Ver apartado de deudas"
          >
            <span className="overview-kpi-label">Deuda</span>
            <span
              className={`overview-kpi-val ${!showDebt ? 'masked-value' : ''}`}
              style={{ color: debtTabs.length > 0 ? 'var(--accent-strong)' : 'var(--text-primary)' }}
            >
              {displayUsd(totals.debtUsd, showDebt)}
            </span>
            <span className="overview-kpi-sub">{debtTabs.length} pend. ›</span>
          </button>
        </div>
      </section>

      {/* Status Filters */}
      <div className="chips-scroll-wrap">
        <div className="chips-scroll" role="tablist" aria-label="Filtrar mesas por estado">
          <button
            type="button"
            role="tab"
            id="mesas-filter-open"
            aria-selected={filter === 'open'}
            className={`filter-chip ${filter === 'open' ? 'active' : ''}`}
            onClick={() => setFilter('open')}
          >
            Abiertas ({openCards.length})
          </button>
          <button
            type="button"
            role="tab"
            id="mesas-filter-all"
            aria-selected={filter === 'all'}
            className={`filter-chip ${filter === 'all' ? 'active' : ''}`}
            onClick={() => setFilter('all')}
          >
            Todas ({totals.totalCount})
          </button>
          <button
            type="button"
            role="tab"
            id="mesas-filter-paid"
            aria-selected={filter === 'paid'}
            className={`filter-chip ${filter === 'paid' ? 'active' : ''}`}
            onClick={() => setFilter('paid')}
          >
            Pagas ({paidTodayTabs.length})
          </button>
          <button
            type="button"
            role="tab"
            id="mesas-filter-detailed"
            aria-selected={filter === 'detailed'}
            className={`filter-chip ${filter === 'detailed' ? 'active' : ''}`}
            onClick={() => setFilter('detailed')}
          >
            Detallado ({detailedCount})
          </button>
        </div>
      </div>

      {/* Unified Overview List */}
      {visibleCount === 0 ? (
        <div className="empty-state" id={`mesas-empty-${filter}`}>
          <h3 className="empty-state-title">
            {filter === 'open'
              ? 'Sin cuentas abiertas'
              : filter === 'paid'
                ? 'Sin cuentas pagas en este turno'
                : filter === 'detailed'
                  ? 'Sin ventas al detallado'
                  : 'Sin cuentas en este turno'}
          </h3>
          {filter === 'open' && (
            <p className="empty-state-text">
              Todas las cuentas del turno están cerradas o aún no abres una mesa.
            </p>
          )}
          {filter === 'detailed' ? (
            <button
              type="button"
              className="btn btn-lagoon"
              onClick={onOpenDetailedSale}
              style={{ marginTop: 4 }}
            >
              <span>Cobrar detallado</span>
            </button>
          ) : filter === 'all' || filter === 'open' ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleOpenNewTab}
              style={{ marginTop: 4 }}
            >
              <IconPlus size={18} />
              <span>Nueva cuenta</span>
            </button>
          ) : null}
        </div>
      ) : (
        <div className="mesas-cards-grid" id="mesas-overview-list">
          {/* Open Accounts */}
          {filteredOpenCards.map(({ tab, units, draftUnits, totalUsd, totalBs, isDetailed }) => (
            <button
              key={tab.id}
              type="button"
              id={`mesa-card-open-${tab.id}`}
              className="mesa-card is-open"
              onClick={() => onOpenTabInComanda(tab.id)}
            >
              <div className="mesa-card-top">
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.98rem' }}>{tab.nombre}</strong>
                    <span className="status-pill ok">Abierta</span>
                    {tab.kind === 'interno' && (
                      <span className="status-pill debt">Cortesía / Interno</span>
                    )}
                    {isDetailed && <span className="status-pill neutral">Detallado</span>}
                    {draftUnits > 0 && (
                      <span className="status-pill debt tabular">+{draftUnits} ronda</span>
                    )}
                  </div>
                  <div
                    className="tabular"
                    style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 3 }}
                  >
                    {units} {units === 1 ? 'producto' : 'productos'} · Toca para abrir
                  </div>
                </div>
                <div className="tabular" style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: '1.05rem', fontWeight: 900 }}>{formatUsd(totalUsd)}</div>
                  <div style={{ fontSize: '0.77rem', color: 'var(--lagoon-strong)', fontWeight: 700 }}>
                    {formatBs(totalBs)}
                  </div>
                </div>
              </div>
              {tab.items.length > 0 && (
                <div className="mesa-card-items">
                  {tab.items.map((i) => `${i.cantidad}× ${i.nombre}`).join(' · ')}
                </div>
              )}
            </button>
          ))}

          {/* Paid Today Accounts */}
          {filteredPaidTabs.map((tab) => {
            const isExpanded = expandedPaidId === tab.id;
            const isDetailed = isDetailedRecord(tab);
            const channelSummary =
              tab.payments.length > 1
                ? `Mixto (${tab.payments.length})`
                : tab.payments[0]
                  ? getChannelLabel(tab.payments[0].channelId, paymentChannels)
                  : 'Paga';
            return (
              <article
                key={tab.id}
                id={`mesa-card-paid-${tab.id}`}
                className="mesa-card is-paid"
              >
                <button
                  type="button"
                  style={{
                    all: 'unset',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    width: '100%',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                  onClick={() => setExpandedPaidId(isExpanded ? null : tab.id)}
                  aria-expanded={isExpanded}
                >
                  <div className="mesa-card-top">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.96rem' }}>{tab.nombre}</strong>
                        <span className="status-pill neutral">Paga</span>
                        {isDetailed && <span className="status-pill ok">Detallado</span>}
                      </div>
                      <div
                        className="tabular"
                        style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 3 }}
                      >
                        {formatTime(tab.closedAt)} · {channelSummary}
                      </div>
                    </div>
                    <div className="tabular" style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ fontSize: '1rem', fontWeight: 800 }}>{formatUsd(tab.totalUsd)}</div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', fontWeight: 700 }}>
                        {formatBs(tab.totalBs)}
                      </div>
                    </div>
                  </div>
                  {isExpanded ? (
                    <div
                      className="tabular"
                      style={{
                        paddingTop: 6,
                        borderTop: '1px solid var(--border-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        fontSize: '0.8rem',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {tab.items.map((item, idx) => (
                        <div
                          key={`${tab.id}_${item.productId}_${idx}`}
                          style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}
                        >
                          <span>
                            <strong>{item.cantidad}×</strong> {item.nombre}
                          </span>
                          <span>{formatUsd(item.subtotalUsd)}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mesa-card-items">
                      {tab.items.map((i) => `${i.cantidad}× ${i.nombre}`).join(' · ')}
                    </div>
                  )}
                </button>
                {isExpanded &&
                  tab.status === 'paid' &&
                  tab.payments.length > 0 &&
                  canEditClosedPayment &&
                  onUpdateClosedTabPayments && (
                    <button
                      type="button"
                      id={`btn-mesa-edit-payment-${tab.id}`}
                      className="btn btn-sm btn-secondary btn-block"
                      onClick={() => setEditingPaymentTab(tab)}
                    >
                      <IconEdit size={15} />
                      <span>Cambiar forma de pago</span>
                    </button>
                  )}
              </article>
            );
          })}
        </div>
      )}
        </>
      )}

      {/* New Account Sheet (creates & opens straight in Comanda) */}
      <BottomSheet
        open={newTabOpen}
        title="Nueva cuenta"
        onClose={() => setNewTabOpen(false)}
        id="mesas-new-tab-sheet"
      >
        <form className="form-stack" onSubmit={handleCreateSubmit}>
          <div className="field-group">
            <label className="field-label" htmlFor="mesas-new-tab-input">
              Mesa o cliente
            </label>
            <input
              id="mesas-new-tab-input"
              type="text"
              className="field-input"
              value={newTabName}
              onChange={(e) => setNewTabName(e.target.value)}
              placeholder="Ej. Mesa 3, Barra..."
              maxLength={32}
            />
          </div>

          <div className="payment-wrap-chips">
            {QUICK_TAB_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`filter-chip ${newTabName === preset ? 'active' : ''}`}
                onClick={() => {
                  setNewTabName(preset);
                  if (preset === 'Consumo Jefe' || preset === 'Cortesía') {
                    setNewTabInternal(true);
                  }
                }}
              >
                {preset}
              </button>
            ))}
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: '0.88rem',
              fontWeight: 700,
              color: 'var(--text-primary)',
            }}
          >
            <input
              type="checkbox"
              id="mesas-new-tab-internal"
              checked={newTabInternal}
              onChange={(e) => setNewTabInternal(e.target.checked)}
            />
            <span>Consumo interno / Cortesía (Jefe o invitado)</span>
          </label>

          <div className="form-row-2">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setNewTabOpen(false)}
            >
              Cancelar
            </button>
            <button
              type="submit"
              id="btn-mesas-confirm-new"
              className="btn btn-primary"
              disabled={!newTabName.trim()}
            >
              Abrir cuenta
            </button>
          </div>
        </form>
      </BottomSheet>

      {/* Settle Debt Sheet directly from Mesas */}
      <BottomSheet
        open={Boolean(settlingDebtTab)}
        title={`Cobrar deuda · ${settlingDebtTab?.nombre ?? ''}`}
        onClose={() => setSettlingDebtTab(null)}
        id="mesas-settle-debt-sheet"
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

      {/* Edit Payment Channel(s) on Paid Account */}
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

      {/* Void Debt Modal (Admin only) */}
      <VoidDebtSheet
        tab={voidingDebtTab}
        busy={voidingBusy}
        onClose={() => setVoidingDebtTab(null)}
        onConfirmVoid={async (tabId, reason, note) => {
          if (voidingBusy || !onVoidDebt) return false;
          setVoidingBusy(true);
          try {
            const res = await onVoidDebt(tabId, reason, note);
            return res !== false;
          } finally {
            setVoidingBusy(false);
          }
        }}
      />
      <ToboDeliverySheet
        open={Boolean(deliveringPendingTobo)}
        title={deliveringPendingTobo ? `Tobo · ${deliveringPendingTobo.tabName}` : 'Tobo'}
        totalUnits={deliveringPendingTobo?.totalUnits ?? 10}
        deliveredUnits={deliveringPendingTobo?.deliveredUnits ?? 0}
        allowedBeerIds={deliveringPendingTobo?.allowedBeerIds ?? []}
        products={products}
        stockItems={stockItems}
        onClose={() => setDeliveringPendingTobo(null)}
        onConfirmRound={(beers) => {
          if (deliveringPendingTobo && onDeliverPendingToboRound) {
            onDeliverPendingToboRound(deliveringPendingTobo.id, beers);
          }
        }}
      />
    </div>
  );
}
