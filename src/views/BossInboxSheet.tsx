import { useMemo, useState } from 'react';
import { BottomSheet } from '../components/BottomSheet';
import { IconAlert, IconCheck } from '../components/Icons';
import type {
  BossInboxItem,
  InboxArea,
  InboxStatus,
  Product,
  StockItem,
} from '../types.ts';
import { formatTime } from '../utils/format.ts';

interface BossInboxSheetProps {
  open: boolean;
  canViewBossInbox: boolean;
  alertsMuted: boolean;
  inboxItems: BossInboxItem[];
  products: Product[];
  stockItems: StockItem[];
  defaultArea: InboxArea;
  onClose: () => void;
  onToggleMute: () => void;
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
  inboxItems,
  products,
  stockItems,
  defaultArea,
  onClose,
  onToggleMute,
  onSendRequest,
  onUpdateStatus,
}: BossInboxSheetProps) {
  const [tab, setTab] = useState<'inbox' | 'send'>(canViewBossInbox ? 'inbox' : 'send');
  const [areaOverride, setAreaOverride] = useState<InboxArea | null>(null);
  const area = areaOverride ?? defaultArea;
  const setArea = (next: InboxArea) => setAreaOverride(next);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [urgency, setUrgency] = useState<'normal' | 'urgente'>('normal');

  const resolvedTab = canViewBossInbox ? tab : 'send';

  const lowStockAlerts = useMemo(() => {
    const list: Array<{ id: string; label: string; area: string; stock: number; out: boolean }> = [];
    for (const s of stockItems) {
      if (!s.available || s.stock <= s.stockMinimo) {
        list.push({
          id: s.id,
          label: s.nombre,
          area: s.area === 'cocina' ? 'Cocina' : s.area === 'botellas' ? 'Botellas' : 'Empaques',
          stock: s.stock,
          out: s.stock === 0 || !s.available,
        });
      }
    }
    for (const p of products) {
      if (p.available === false || p.stock <= p.stockMinimo) {
        list.push({
          id: p.id,
          label: p.nombre,
          area: p.categoria,
          stock: p.stock,
          out: p.stock === 0 || p.available === false,
        });
      }
    }
    return list;
  }, [products, stockItems]);

  const sortedInbox = useMemo(() => {
    return [...inboxItems].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [inboxItems]);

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
      title={canViewBossInbox ? 'Bandeja del Jefe' : 'Pedir al Jefe'}
      onClose={onClose}
      id="boss-inbox-sheet"
    >
      <div className="form-stack">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 700 }}>
            Avisos y alertas en este equipo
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

        {canViewBossInbox && (
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn ${resolvedTab === 'inbox' ? 'active' : ''}`}
              onClick={() => setTab('inbox')}
            >
              Bandeja ({sortedInbox.filter((i) => i.status !== 'done').length})
            </button>
            <button
              type="button"
              className={`segmented-btn ${resolvedTab === 'send' ? 'active' : ''}`}
              onClick={() => setTab('send')}
            >
              + Nueva solicitud
            </button>
          </div>
        )}

        {resolvedTab === 'send' ? (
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
        ) : (
          <div className="form-stack">
            {/* Automatic Low-Stock Alerts */}
            {lowStockAlerts.length > 0 && (
              <div className="card-elevated form-stack" style={{ gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', fontWeight: 800, color: 'var(--accent-strong)' }}>
                  <IconAlert size={15} />
                  <span>Alertas de stock ({lowStockAlerts.length})</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {lowStockAlerts.slice(0, 14).map((a) => (
                    <span key={a.id} className={`status-pill tabular ${a.out ? 'out' : 'low'}`}>
                      {a.label} ({a.out ? '0/OFF' : a.stock})
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Team Requests */}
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
