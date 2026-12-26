import { useState } from 'react';
import { IconCheck } from '../components/Icons';
import type { UserProfile, UserStations } from '../types.ts';

interface TeamManageSectionProps {
  currentUser: UserProfile;
  users: UserProfile[];
  emailsByUid: Record<string, string>;
  adminPin?: string;
  onUpdateUser: (profile: UserProfile) => void;
  onTurnOffAllShift: () => void;
  onSaveAdminPin: (pin: string) => void;
}

const STATION_META: Array<{ key: keyof UserStations; label: string }> = [
  { key: 'mesero', label: 'Mesero' },
  { key: 'bartender', label: 'Bartender' },
  { key: 'cocinero', label: 'Cocinero' },
  { key: 'cajeroSoft', label: 'Cobro Soft' },
  { key: 'cajeroFull', label: 'Caja Full' },
];

export function TeamManageSection({
  currentUser,
  users,
  emailsByUid,
  adminPin = '',
  onUpdateUser,
  onTurnOffAllShift,
  onSaveAdminPin,
}: TeamManageSectionProps) {
  const [pinDraft, setPinDraft] = useState<string | null>(null);
  const pinValue = pinDraft ?? adminPin;

  const pendingUsers = users.filter((u) => u.status === 'pending');
  const approvedUsers = users
    .filter((u) => u.status === 'approved')
    .sort((a, b) => Number(b.isOwner) - Number(a.isOwner) || a.displayName.localeCompare(b.displayName, 'es'));
  const revokedUsers = users.filter((u) => u.status === 'revoked');

  const toggleStation = (u: UserProfile, key: keyof UserStations) => {
    const nextStations = { ...u.stations, [key]: !u.stations[key] };
    onUpdateUser({ ...u, stations: nextStations });
  };

  return (
    <section className="card form-stack" aria-label="Equipo y permisos">
      <div className="section-header">
        <h3 className="section-title" style={{ fontSize: '0.96rem' }}>
          Equipo y permisos ({approvedUsers.length})
        </h3>
        <button
          type="button"
          id="btn-off-shift-all"
          className="btn btn-xs btn-secondary"
          onClick={onTurnOffAllShift}
        >
          Apagar turno al equipo
        </button>
      </div>

      {/* Pending Approvals (Sala de espera) */}
      {pendingUsers.length > 0 && (
        <div className="form-stack" style={{ gap: 8 }}>
          <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--accent-strong)' }}>
            Solicitudes pendientes ({pendingUsers.length})
          </div>
          {pendingUsers.map((u) => (
            <div key={u.uid} className="card-elevated form-stack" style={{ gap: 8 }}>
              <div>
                <strong style={{ fontSize: '0.92rem' }}>{u.displayName}</strong>
                {emailsByUid[u.uid] && (
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {emailsByUid[u.uid]}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-xs btn-primary"
                  style={{ flex: 1 }}
                  onClick={() =>
                    onUpdateUser({
                      ...u,
                      status: 'approved',
                      onShift: true,
                      stations: { ...u.stations, mesero: true },
                    })
                  }
                >
                  <IconCheck size={14} />
                  <span>Aprobar</span>
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-danger"
                  onClick={() =>
                    onUpdateUser({ ...u, status: 'revoked', onShift: false, isAdmin: false })
                  }
                >
                  Rechazar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Approved Staff */}
      <div className="form-stack" style={{ gap: 8 }}>
        {approvedUsers.map((u) => {
          const canEditMember = !u.isOwner && (currentUser.isOwner || !u.isAdmin);
          return (
            <div key={u.uid} className="card-elevated form-stack" style={{ gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.92rem' }}>{u.displayName}</strong>
                    {u.isOwner && <span className="status-pill ok">Jefe</span>}
                    {u.isAdmin && !u.isOwner && <span className="status-pill debt">Admin</span>}
                  </div>
                  {emailsByUid[u.uid] && (
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      {emailsByUid[u.uid]}
                    </div>
                  )}
                </div>

                {canEditMember && (
                  <button
                    type="button"
                    className={`toggle-pill ${u.onShift ? 'on' : ''}`}
                    onClick={() => onUpdateUser({ ...u, onShift: !u.onShift })}
                    aria-pressed={u.onShift}
                    title="Activar o pausar acceso hoy"
                  >
                    {u.onShift ? 'En turno' : 'OFF hoy'}
                  </button>
                )}
              </div>

              {canEditMember && (
                <>
                  <div className="payment-wrap-chips">
                    {STATION_META.map(({ key, label }) => (
                      <button
                        key={key}
                        type="button"
                        className={`filter-chip ${u.stations[key] ? 'active' : ''}`}
                        onClick={() => toggleStation(u, key)}
                      >
                        {label}
                      </button>
                    ))}
                    {currentUser.isOwner && (
                      <button
                        type="button"
                        className={`filter-chip ${u.isAdmin ? 'active' : ''}`}
                        onClick={() => onUpdateUser({ ...u, isAdmin: !u.isAdmin })}
                      >
                        Admin
                      </button>
                    )}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      style={{ color: 'var(--danger-text)' }}
                      onClick={() =>
                        onUpdateUser({ ...u, status: 'revoked', onShift: false, isAdmin: false })
                      }
                    >
                      Desvincular correo
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* Revoked Accounts (can re-enable if needed) */}
      {revokedUsers.length > 0 && (
        <details className="closure-help">
          <summary>Correos desvinculados ({revokedUsers.length})</summary>
          <div className="form-stack" style={{ marginTop: 8, gap: 6 }}>
            {revokedUsers.map((u) => (
              <div
                key={u.uid}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
              >
                <span style={{ fontSize: '0.82rem' }}>
                  {u.displayName} {emailsByUid[u.uid] ? `(${emailsByUid[u.uid]})` : ''}
                </span>
                {(currentUser.isOwner || !u.isAdmin) && (
                  <button
                    type="button"
                    className="btn btn-xs btn-secondary"
                    onClick={() => onUpdateUser({ ...u, status: 'approved', onShift: false })}
                  >
                    Reactivar
                  </button>
                )}
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Optional Admin PIN (Owner only) */}
      {currentUser.isOwner ? (
        <div className="field-group" style={{ paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
          <label className="field-label" htmlFor="settings-admin-pin">
            PIN Modo Admin (opcional, 4–6 dígitos)
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              id="settings-admin-pin"
              type="password"
              inputMode="numeric"
              maxLength={6}
              className="field-input tabular"
              style={{ flex: 1 }}
              value={pinValue}
              onChange={(e) => setPinDraft(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="Dejar vacío para sin PIN"
            />
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => {
                onSaveAdminPin(pinValue);
                setPinDraft(null);
              }}
            >
              Guardar PIN
            </button>
          </div>
        </div>
      ) : (
        <div
          style={{
            paddingTop: 6,
            borderTop: '1px solid var(--border-subtle)',
            fontSize: '0.78rem',
            color: 'var(--text-muted)',
          }}
        >
          Solo el Jefe puede cambiar el PIN de modo Admin o editar otros Admins.
        </div>
      )}
    </section>
  );
}
