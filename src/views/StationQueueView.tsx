import { useMemo, useState } from 'react';
import { IconAlert, IconCheck } from '../components/Icons';
import { ToboDeliverySheet } from '../components/ToboDeliverySheet';
import { formatSelectedOptionsSummary } from '../data/options.ts';
import type {
  OpenTab,
  PendingToboRecord,
  PrepStatus,
  Product,
  StockItem,
  TabItem,
  ToboRoundBeer,
} from '../types.ts';
import { formatTime } from '../utils/format.ts';

interface StationQueueViewProps {
  openTabs: OpenTab[];
  pendingTobos?: PendingToboRecord[];
  products?: Product[];
  stockItems?: StockItem[];
  canCocina: boolean;
  canBarra: boolean;
  alertsMuted: boolean;
  onToggleMute: () => void;
  onUpdateItemStatus: (tabId: string, lineKey: string, nextStatus: PrepStatus) => void;
  onCancelPendingItem: (tabId: string, lineKey: string) => void;
  onReportItemWaste: (tab: OpenTab, item: TabItem, lineKey: string) => void;
  onDeliverPendingToboRound?: (toboId: string, beers: ToboRoundBeer[]) => void;
  onDeliverOpenToboRound?: (tabId: string, lineKey: string, beers: ToboRoundBeer[]) => void;
}

interface QueueTicket {
  tab: OpenTab;
  item: TabItem;
  lineKey: string;
  station: 'cocina' | 'barra';
  status: PrepStatus;
}

export function StationQueueView({
  openTabs,
  pendingTobos = [],
  products = [],
  stockItems = [],
  canCocina,
  canBarra,
  alertsMuted,
  onToggleMute,
  onUpdateItemStatus,
  onCancelPendingItem,
  onReportItemWaste,
  onDeliverPendingToboRound,
  onDeliverOpenToboRound,
}: StationQueueViewProps) {
  const defaultStation: 'cocina' | 'barra' = canCocina ? 'cocina' : 'barra';
  const [activeStation, setActiveStation] = useState<'cocina' | 'barra'>(defaultStation);
  const [barFilter, setBarFilter] = useState<'drinks' | 'all'>('drinks');
  const [deliveringPending, setDeliveringPending] = useState<PendingToboRecord | null>(null);
  const [deliveringOpen, setDeliveringOpen] = useState<{
    tabId: string;
    tabName: string;
    item: TabItem;
    lineKey: string;
  } | null>(null);

  const activePendingTobos = useMemo(
    () => pendingTobos.filter((t) => t.status === 'pending' && t.deliveredUnits < t.totalUnits),
    [pendingTobos],
  );

  const resolvedStation: 'cocina' | 'barra' =
    activeStation === 'cocina' && canCocina
      ? 'cocina'
      : activeStation === 'barra' && canBarra
        ? 'barra'
        : defaultStation;

  const { cocinaTickets, barraTickets } = useMemo(() => {
    const cocina: QueueTicket[] = [];
    const barra: QueueTicket[] = [];

    for (const tab of openTabs) {
      tab.items.forEach((item, idx) => {
        const status: PrepStatus = item.prepStatus ?? 'pending';
        if (status === 'delivered') return;
        const lineKey = item.lineId ?? `${item.productId}_${idx}`;
        const station = item.station === 'cocina' ? 'cocina' : 'barra';
        const ticket: QueueTicket = { tab, item, lineKey, station, status };
        if (station === 'cocina') {
          cocina.push(ticket);
        } else {
          barra.push(ticket);
        }
      });
    }

    const rank = (s: PrepStatus) => (s === 'pending' ? 0 : s === 'preparing' ? 1 : 2);
    const sortTickets = (a: QueueTicket, b: QueueTicket) => {
      const r = rank(a.status) - rank(b.status);
      if (r !== 0) return r;
      const tA = new Date(a.item.orderedAt ?? a.tab.updatedAt).getTime();
      const tB = new Date(b.item.orderedAt ?? b.tab.updatedAt).getTime();
      return tA - tB;
    };

    cocina.sort(sortTickets);
    barra.sort(sortTickets);
    return { cocinaTickets: cocina, barraTickets: barra };
  }, [openTabs]);

  const visibleTickets = useMemo(() => {
    if (resolvedStation === 'cocina') return cocinaTickets;
    if (barFilter === 'all') return barraTickets;
    return barraTickets.filter((t) => !t.item.isQuickBeer);
  }, [resolvedStation, cocinaTickets, barraTickets, barFilter]);

  const drinksOnlyCount = useMemo(
    () => barraTickets.filter((t) => !t.item.isQuickBeer).length,
    [barraTickets],
  );

  return (
    <div className="view-section">
      <div className="section-header">
        <h2 className="section-title">
          {resolvedStation === 'cocina' ? 'Cocina' : 'Barra'}
        </h2>
        <button
          type="button"
          id="btn-station-mute"
          className={`btn btn-sm ${alertsMuted ? 'btn-secondary' : 'btn-lagoon'}`}
          onClick={onToggleMute}
        >
          {alertsMuted ? 'Silenciado' : 'Sonido ON'}
        </button>
      </div>

      {canCocina && canBarra && (
        <div className="segmented" role="tablist" aria-label="Estación">
          <button
            type="button"
            role="tab"
            id="queue-tab-cocina"
            aria-selected={resolvedStation === 'cocina'}
            className={`segmented-btn tabular ${resolvedStation === 'cocina' ? 'active' : ''}`}
            onClick={() => setActiveStation('cocina')}
          >
            Cocina ({cocinaTickets.length})
          </button>
          <button
            type="button"
            role="tab"
            id="queue-tab-barra"
            aria-selected={resolvedStation === 'barra'}
            className={`segmented-btn tabular ${resolvedStation === 'barra' ? 'active' : ''}`}
            onClick={() => setActiveStation('barra')}
          >
            Barra ({drinksOnlyCount})
          </button>
        </div>
      )}

      {resolvedStation === 'barra' && activePendingTobos.length > 0 && (
        <section className="card form-stack" id="barra-pending-tobos" style={{ gap: 8 }}>
          <strong style={{ fontSize: '0.9rem', color: 'var(--accent-strong)' }}>
            Tobos pagados por entregar ({activePendingTobos.length})
          </strong>
          {activePendingTobos.map((pt) => (
            <div
              key={pt.id}
              className="card-elevated"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '9px 11px' }}
            >
              <div>
                <div style={{ fontWeight: 800, fontSize: '0.9rem' }}>{pt.tabName}</div>
                <div className="tabular" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Entregadas {pt.deliveredUnits}/{pt.totalUnits}
                </div>
              </div>
              {onDeliverPendingToboRound && (
                <button
                  type="button"
                  className="btn btn-xs btn-lagoon"
                  onClick={() => setDeliveringPending(pt)}
                >
                  + Tanda
                </button>
              )}
            </div>
          ))}
        </section>
      )}

      {resolvedStation === 'barra' && (
        <div className="chips-scroll" aria-label="Filtro de barra">
          <button
            type="button"
            id="bar-filter-drinks"
            className={`filter-chip tabular ${barFilter === 'drinks' ? 'active' : ''}`}
            onClick={() => setBarFilter('drinks')}
          >
            Tragos y Servicios ({drinksOnlyCount})
          </button>
          <button
            type="button"
            id="bar-filter-all"
            className={`filter-chip tabular ${barFilter === 'all' ? 'active' : ''}`}
            onClick={() => setBarFilter('all')}
          >
            Todo incl. cervezas ({barraTickets.length})
          </button>
        </div>
      )}

      {visibleTickets.length === 0 ? (
        <div className="empty-state">
          <h3 className="empty-state-title">
            {resolvedStation === 'cocina'
              ? 'Sin pedidos en cocina'
              : 'Sin tragos pendientes en barra'}
          </h3>
        </div>
      ) : (
        <div className="mesas-cards-grid" id="station-queue-list">
          {visibleTickets.map(({ tab, item, lineKey, status }) => {
            const serviceLabel =
              tab.serviceType === 'delivery'
                ? 'Delivery'
                : tab.serviceType === 'llevar'
                  ? 'Para llevar'
                  : null;
            return (
              <article
                key={`${tab.id}_${lineKey}`}
                className={`card form-stack queue-ticket is-${status}`}
                style={{ gap: 9 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.96rem' }}>{tab.nombre}</strong>
                      {serviceLabel && <span className="status-pill debt">{serviceLabel}</span>}
                      {item.isQuickBeer && <span className="status-pill neutral">Despacho mesero</span>}
                    </div>
                    <div className="tabular" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 2 }}>
                      {formatTime(item.orderedAt ?? tab.updatedAt)}
                    </div>
                  </div>
                  <span
                    className={`status-pill ${
                      status === 'pending' ? 'debt' : status === 'preparing' ? 'low' : 'ok'
                    }`}
                  >
                    {status === 'pending'
                      ? 'Pendiente'
                      : status === 'preparing'
                        ? 'Preparando'
                        : 'Listo'}
                  </span>
                </div>

                <div style={{ fontSize: '1.04rem', fontWeight: 800 }}>
                  <span className="tabular" style={{ color: 'var(--accent-strong)', marginRight: 6 }}>
                    {item.cantidad}×
                  </span>
                  {item.nombre}
                </div>

                {((item.selectedOptions && item.selectedOptions.length > 0) ||
                  item.isTobo ||
                  item.mixerLabel ||
                  (item.removed && item.removed.length > 0) ||
                  (item.extras && item.extras.length > 0) ||
                  item.note) && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {item.selectedOptions && item.selectedOptions.length > 0 && (
                      <span className="status-pill ok">
                        {formatSelectedOptionsSummary(item.selectedOptions)}
                      </span>
                    )}
                    {item.isTobo && (
                      <span className="status-pill debt tabular">
                        {item.toboDelivered ?? 0}/{item.toboTotal ?? 10} entregadas
                      </span>
                    )}
                    {item.mixerLabel && (
                      <span className="status-pill ok">Con {item.mixerLabel}</span>
                    )}
                    {item.removed?.map((ing) => (
                      <span key={ing} className="status-pill out">
                        Sin {ing}
                      </span>
                    ))}
                    {item.extras?.map((ex) => (
                      <span key={ex.id} className="status-pill ok">
                        + {ex.label}
                      </span>
                    ))}
                    {item.note && (
                      <span className="status-pill neutral">“{item.note}”</span>
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {item.isTobo &&
                    (item.toboDelivered ?? 0) < (item.toboTotal ?? 10) &&
                    onDeliverOpenToboRound && (
                      <button
                        type="button"
                        className="btn btn-sm btn-lagoon"
                        onClick={() =>
                          setDeliveringOpen({ tabId: tab.id, tabName: tab.nombre, item, lineKey })
                        }
                      >
                        + Tanda ({item.toboDelivered ?? 0}/{item.toboTotal ?? 10})
                      </button>
                    )}
                  {status === 'pending' && (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        style={{ flex: 1 }}
                        onClick={() => onUpdateItemStatus(tab.id, lineKey, 'preparing')}
                      >
                        Preparando
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-lagoon"
                        onClick={() => onUpdateItemStatus(tab.id, lineKey, 'ready')}
                      >
                        <IconCheck size={15} />
                        <span>Listo</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        style={{ color: 'var(--danger-text)' }}
                        onClick={() => onCancelPendingItem(tab.id, lineKey)}
                        title="Cancelar antes de preparar (devuelve stock)"
                      >
                        Cancelar
                      </button>
                    </>
                  )}

                  {status === 'preparing' && (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        style={{ flex: 1 }}
                        onClick={() => onUpdateItemStatus(tab.id, lineKey, 'ready')}
                      >
                        <IconCheck size={16} />
                        <span>Marcar Listo</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => onReportItemWaste(tab, item, lineKey)}
                      >
                        <IconAlert size={15} />
                        <span>Dañado</span>
                      </button>
                    </>
                  )}

                  {status === 'ready' && (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        style={{ flex: 1 }}
                        onClick={() => onUpdateItemStatus(tab.id, lineKey, 'delivered')}
                      >
                        Entregado
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => onReportItemWaste(tab, item, lineKey)}
                      >
                        Devuelto
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <ToboDeliverySheet
        open={Boolean(deliveringPending)}
        title={deliveringPending ? `Tobo · ${deliveringPending.tabName}` : 'Tobo'}
        totalUnits={deliveringPending?.totalUnits ?? 10}
        deliveredUnits={deliveringPending?.deliveredUnits ?? 0}
        allowedBeerIds={deliveringPending?.allowedBeerIds ?? []}
        products={products}
        stockItems={stockItems}
        onClose={() => setDeliveringPending(null)}
        onConfirmRound={(beers) => {
          if (deliveringPending && onDeliverPendingToboRound) {
            onDeliverPendingToboRound(deliveringPending.id, beers);
          }
        }}
      />

      <ToboDeliverySheet
        open={Boolean(deliveringOpen)}
        title={deliveringOpen ? `Tobo · ${deliveringOpen.tabName}` : 'Tobo'}
        totalUnits={deliveringOpen?.item.toboTotal ?? 10}
        deliveredUnits={deliveringOpen?.item.toboDelivered ?? 0}
        allowedBeerIds={deliveringOpen?.item.toboBeerIds ?? []}
        products={products}
        stockItems={stockItems}
        onClose={() => setDeliveringOpen(null)}
        onConfirmRound={(beers) => {
          if (deliveringOpen && onDeliverOpenToboRound) {
            onDeliverOpenToboRound(deliveringOpen.tabId, deliveringOpen.lineKey, beers);
          }
        }}
      />
    </div>
  );
}
