import { useMemo, useState } from 'react';
import { BottomSheet } from '../components/BottomSheet';
import { IconAlert, IconBell, IconCheck } from '../components/Icons';
import type {
  BossInboxItem,
  InboxArea,
  InboxStatus,
  Product,
  StockItem,
} from '../types.ts';
import type { LiveAlertEvent } from '../utils/alerts.ts';
import { formatTime } from '../utils/format.ts';

interface BossInboxSheetProps {
  open: boolean;
  canViewBossInbox: boolean;
  alertsMuted: boolean;
  recentAlerts: LiveAlertEvent[];
  notifPermission: NotificationPermission | 'unsupported';
  wakeLockEnabled: boolean;
  wakeLockSupported: boolean;
  inboxItems: BossInboxItem[];
  products: Product[];
  stockItems: StockItem[];
  defaultArea: InboxArea;
  onClose: () => void;
  onToggleMute: () => void;
  onEnableNotifications: () => void;
  onTestAlert: () => void;
  onToggleWakeLock: () => void;
  onSendRequest: (payload: {
    fromArea: InboxArea;
    title: string;
    note?: string;
    urgency: 'normal' | 'urgente';
  }) => void;
  onUpdateStatus: (item: BossInboxItem, status: InboxStatus) => void;
}

const AREA_LABELS: Record<InboxArea, string> = {
  cocina: 'Cocina',
  barra: 'Barra',
  salon: 'Salón',
  caja: 'Caja',
  empaques: 'Empaques',
};

export function BossInboxSheet({
  open,
  canViewBossInbox,
  alertsMuted,
  recentAlerts,
  notifPermission,
  wakeLockEnabled,
  wakeLockSupported,
  inboxItems,
  products,
  stockItems,
  defaultArea,
  onClose,
  onToggleMute,
  onEnableNotifications,
  onTestAlert,
  onToggleWakeLock,
  onSendRequest,
  onUpdateStatus,
}: BossInboxSheetProps) {
  const [tab, setTab] = useState<'alerts' | 'inbox' | 'send'>('alerts');
  const [areaOverride, setAreaOverride] = useState<InboxArea | null>(null);
  const area = areaOverride ?? defaultArea;
  const setArea = (next: InboxArea) => setAreaOverride(next);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [urgency, setUrgency] = useState<'normal' | 'urgente'>('normal');

  const resolvedTab = tab === 'inbox' && !canViewBossInbox ? 'alerts' : tab;

  const { outAlerts, lowOnlyAlerts } = useMemo(() => {
    const out: Array<{ id: string; label: string; area: string; stock: number }> = [];
    const low: Array<{ id: string; label: string; area: string; stock: number }> = [];

    for (const s of stockItems) {
      const areaLabel =
        s.area === 'cocina' ? 'Cocina' : s.area === 'botellas' ? 'Botellas' : 'Empaques';
      if (!s.available || s.stock === 0) {
        out.push({ id: `stk_${s.id}`, label: s.nombre, area: areaLabel, stock: s.stock });
      } else if (s.stock <= s.stockMinimo) {
        low.push({ id: `stk_${s.id}`, label: s.nombre, area: areaLabel, stock: s.stock });
      }
    }
    for (const p of products) {
      if (p.available === false || p.stock === 0) {
        out.push({ id: `prod_${p.id}`, label: p.nombre, area: p.categoria, stock: p.stock });
      } else if (p.stock <= p.stockMinimo) {
        low.push({ id: `prod_${p.id}`, label: p.nombre, area: p.categoria, stock: p.stock });
      }
    }
    return { outAlerts: out, lowOnlyAlerts: low };
  }, [products, stockItems]);

  const sortedInbox = useMemo(() => {
    return [...inboxItems].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [inboxItems]);

  const openInboxCount = useMemo(
    () => sortedInbox.filter((i) => i.status !== 'done').length,
    [sortedInbox],
  );
  const totalAlertsCount = outAlerts.length + lowOnlyAlerts.length + recentAlerts.length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = title.trim();
    if (!clean) return;
    onSendRequest({
      fromArea: area,
      title: clean,
      note: note.trim() || undefined,
      urgency,
    });
    setTitle('');
    setNote('');
    setUrgency('normal');
    if (!canViewBossInbox) {
      onClose();
    } else {
      setTab('inbox');
    }
  };

  return (
    <BottomSheet
      open={open}
      title="Alertas y avisos"
      onClose={onClose}
      id="boss-inbox-sheet"
      variant="drawer"
    >
      <div className="form-stack">
        {/* Navigation Tabs */}
        <div className={`segmented ${canViewBossInbox ? 'cols-3' : 'cols-2'}`}>
          <button
            type="button"
            id="inbox-tab-alerts"
            className={`segmented-btn ${resolvedTab === 'alerts' ? 'active' : ''}`}
            onClick={() => setTab('alerts')}
          >
            Alertas ({totalAlertsCount})
          </button>
          {canViewBossInbox && (
            <button
              type="button"
              id="inbox-tab-requests"
              className={`segmented-btn ${resolvedTab === 'inbox' ? 'active' : ''}`}
              onClick={() => setTab('inbox')}
            >
              Bandeja ({openInboxCount})
            </button>
          )}
          <button
            type="button"
            id="inbox-tab-send"
            className={`segmented-btn ${resolvedTab === 'send' ? 'active' : ''}`}
            onClick={() => setTab('send')}
          >
            {canViewBossInbox ? '+ Solicitar' : 'Pedir al Jefe'}
          </button>
        </div>

        {resolvedTab === 'alerts' && (
          <div className="form-stack">
            {/* Device Alert Controls */}
            <div className="card-elevated form-stack" style={{ gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                  Sonido y vibración
                </span>
                <button
                  type="button"
                  id="btn-inbox-mute-toggle"
                  className={`toggle-pill ${!alertsMuted ? 'on' : ''}`}
                  onClick={onToggleMute}
                >
                  {alertsMuted ? 'Silenciado' : 'Activos'}
                </button>
              </div>

              {wakeLockSupported && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                    Mantener pantalla encendida
                  </span>
                  <button
                    type="button"
                    id="btn-toggle-wakelock"
                    className={`toggle-pill ${wakeLockEnabled ? 'on' : ''}`}
                    onClick={onToggleWakeLock}
                  >
                    {wakeLockEnabled ? 'Activa' : 'Normal'}
                  </button>
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {notifPermission === 'default' && (
                  <button
                    type="button"
                    id="btn-enable-system-notifs"
                    className="btn btn-xs btn-primary"
                    onClick={onEnableNotifications}
                  >
                    <IconBell size={14} />
                    <span>Activar avisos fuera del navegador</span>
                  </button>
                )}
                {notifPermission === 'granted' && (
                  <span className="status-pill ok">Avisos activos</span>
                )}
                {notifPermission === 'denied' && (
                  <span style={{ fontSize: '0.76rem', color: 'var(--danger-text)', fontWeight: 700 }}>
                    Permiso bloqueado en el navegador
                  </span>
                )}
                <button
                  type="button"
                  id="btn-test-alert"
                  className="btn btn-xs btn-secondary"
                  onClick={onTestAlert}
                >
                  Probar alerta
                </button>
              </div>
            </div>

            {/* Recent Session Events */}
            {recentAlerts.length > 0 && (
              <div className="form-stack" style={{ gap: 6 }}>
                <strong style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  Avisos recientes ({recentAlerts.length})
                </strong>
                {recentAlerts.slice(0, 10).map((evt) => (
                  <div
                    key={evt.id}
                    className="card-elevated"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: 8,
                      padding: '9px 11px',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.84rem', fontWeight: 800 }}>
                        {evt.title}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        {evt.body}
                      </div>
                    </div>
                    <span
                      className="tabular"
                      style={{ fontSize: '0.72rem', color: 'var(--text-muted)', flexShrink: 0 }}
                    >
                      {formatTime(evt.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Disabled / Out of Stock */}
            {outAlerts.length > 0 && (
              <div className="card-elevated form-stack" style={{ gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', fontWeight: 800, color: 'var(--danger-text)' }}>
                  <IconAlert size={15} />
                  <span>Apagados / Agotados ({outAlerts.length})</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {outAlerts.slice(0, 20).map((a) => (
                    <span key={a.id} className="status-pill out tabular">
                      {a.label} ({a.stock === 0 ? '0' : 'OFF'})
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Low Stock Only */}
            {lowOnlyAlerts.length > 0 && (
              <div className="card-elevated form-stack" style={{ gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', fontWeight: 800, color: 'var(--accent-strong)' }}>
                  <IconAlert size={15} />
                  <span>Por acabarse / stock bajo ({lowOnlyAlerts.length})</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {lowOnlyAlerts.slice(0, 20).map((a) => (
                    <span key={a.id} className="status-pill low tabular">
                      {a.label} ({a.stock})
                    </span>
                  ))}
                </div>
              </div>
            )}

            {recentAlerts.length === 0 && outAlerts.length === 0 && lowOnlyAlerts.length === 0 && (
              <div className="empty-state" style={{ padding: '20px 12px' }}>
                <h4 className="empty-state-title">Todo el menú y stock está al día</h4>
              </div>
            )}
          </div>
        )}

        {resolvedTab === 'send' && (
          <form className="form-stack" onSubmit={handleSubmit}>
            <div className="field-group">
              <span className="field-label">Puesto / Área</span>
              <div className="payment-wrap-chips">
                {(Object.keys(AREA_LABELS) as InboxArea[]).map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={`filter-chip ${area === a ? 'active' : ''}`}
                    onClick={() => setArea(a)}
                  >
                    {AREA_LABELS[a]}
                  </button>
                ))}
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="inbox-title-input">
                ¿Qué hace falta?
              </label>
              <input
                id="inbox-title-input"
                type="text"
                className="field-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Falta hielo, pedir pan brioche, bolsas…"
                maxLength={80}
                required
              />
            </div>

            <div className="field-group">
              <span className="field-label">Prioridad</span>
              <div className="segmented">
                <button
                  type="button"
                  className={`segmented-btn ${urgency === 'normal' ? 'active' : ''}`}
                  onClick={() => setUrgency('normal')}
                >
                  Normal
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${urgency === 'urgente' ? 'active' : ''}`}
                  onClick={() => setUrgency('urgente')}
                >
                  Urgente
                </button>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="inbox-note-input">
                Detalle (opcional)
              </label>
              <input
                id="inbox-note-input"
                type="text"
                className="field-input"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Cantidad o proveedor…"
                maxLength={120}
              />
            </div>

            <button type="submit" id="btn-send-boss-request" className="btn btn-lg btn-primary btn-block">
              <IconCheck size={18} />
              <span>Enviar al Jefe</span>
            </button>
          </form>
        )}

        {resolvedTab === 'inbox' && canViewBossInbox && (
          <div className="form-stack">
            {sortedInbox.length === 0 ? (
              <div className="empty-state" style={{ padding: '20px 12px' }}>
                <h4 className="empty-state-title">Sin solicitudes pendientes</h4>
              </div>
            ) : (
              sortedInbox.slice(0, 30).map((item) => (
                <article key={item.id} className="card-elevated form-stack" style={{ gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.92rem' }}>{item.title}</strong>
                        {item.urgency === 'urgente' && (
                          <span className="status-pill out">Urgente</span>
                        )}
                        <span className="status-pill neutral">{AREA_LABELS[item.fromArea]}</span>
                      </div>
                      <div className="tabular" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 2 }}>
                        {item.fromName} · {formatTime(item.createdAt)}
                      </div>
                      {item.note && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                          {item.note}
                        </div>
                      )}
                    </div>
                    <span
                      className={`status-pill ${
                        item.status === 'done' ? 'ok' : item.status === 'seen' ? 'low' : 'debt'
                      }`}
                    >
                      {item.status === 'done' ? 'Listo' : item.status === 'seen' ? 'Visto' : 'Nuevo'}
                    </span>
                  </div>

                  {item.status !== 'done' && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      {item.status === 'open' && (
                        <button
                          type="button"
                          className="btn btn-xs btn-secondary"
                          onClick={() => onUpdateStatus(item, 'seen')}
                        >
                          Marcar visto
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-xs btn-primary"
                        onClick={() => onUpdateStatus(item, 'done')}
                      >
                        <IconCheck size={14} />
                        <span>Resuelto / Comprado</span>
                      </button>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
