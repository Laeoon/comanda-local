import { useEffect, useState } from 'react';
import { BrandLogo } from '../components/BrandLogo';
import { IconAlert } from '../components/Icons';
import type { UserProfile } from '../types.ts';

function SlowLoadHelp({ onContinueLocal }: { onContinueLocal?: () => void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), 5000);
    return () => window.clearTimeout(t);
  }, []);
  if (!slow) return null;
  return (
    <div className="form-stack" style={{ marginTop: 14 }}>
      <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
        Está tardando más de lo normal. Revisa tu conexión.
      </p>
      <button type="button" className="btn btn-primary btn-block" onClick={() => window.location.reload()}>
        Reintentar
      </button>
      {onContinueLocal && (
        <button type="button" className="btn btn-secondary btn-block" onClick={onContinueLocal}>
          Usar modo sin conexión (no sincroniza)
        </button>
      )}
    </div>
  );
}

interface AuthGateViewProps {
  mode: 'signed_out' | 'loading' | 'pending' | 'off_shift' | 'revoked' | 'profile_error';
  profile?: UserProfile | null;
  email?: string | null;
  error?: string;
  busy?: boolean;
  onSignInGoogle: () => void;
  onSignOut: () => void;
  onRetryProfile?: () => void;
  onContinueLocal?: () => void;
}

export function AuthGateView({
  mode,
  profile,
  email,
  error,
  busy = false,
  onSignInGoogle,
  onSignOut,
  onRetryProfile,
  onContinueLocal,
}: AuthGateViewProps) {
  return (
    <div className="auth-gate-shell">
      <div className="auth-gate-card card">
        <div className="auth-brand-row">
          <div className="brand-mark" style={{ width: 42, height: 42 }}>
            <BrandLogo size={38} />
          </div>
          <div>
            <h1 className="section-title" style={{ fontSize: '1.24rem' }}>
              PLAY · CAFÉ
            </h1>
            <p style={{ margin: '2px 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Equipo sincronizado en tiempo real
            </p>
          </div>
        </div>

        {mode === 'loading' && (
          <div className="empty-state" style={{ padding: '26px 12px' }}>
            <h2 className="empty-state-title">Verificando acceso…</h2>
            <SlowLoadHelp onContinueLocal={onContinueLocal} />
          </div>
        )}

        {mode === 'signed_out' && (
          <div className="form-stack">
            <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Inicia sesión con tu cuenta de Google para entrar a tu estación (Mesero, Barra, Cocina o Caja).
            </p>

            {error && (
              <div className="banner danger" role="alert">
                <IconAlert size={17} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              id="btn-google-signin"
              className="btn btn-lg btn-primary btn-block"
              disabled={busy}
              onClick={onSignInGoogle}
            >
              <span>{busy ? 'Conectando…' : 'Entrar con Google'}</span>
            </button>

            {onContinueLocal && (
              <details
                id="emergency-local-disclosure"
                style={{ marginTop: 4, fontSize: '0.82rem', color: 'var(--text-muted)' }}
              >
                <summary style={{ cursor: 'pointer', textAlign: 'center', padding: '6px 0' }}>
                  ¿Sin conexión? Modo de emergencia
                </summary>
                <div className="form-stack" style={{ marginTop: 8, gap: 8 }}>
                  <p style={{ margin: 0, fontSize: '0.8rem', lineHeight: 1.4, textAlign: 'center' }}>
                    Este modo no sincroniza con Caja ni Cocina. Úsalo solo si falla el internet.
                  </p>
                  <button
                    type="button"
                    id="btn-emergency-local"
                    className="btn btn-sm btn-ghost btn-block"
                    onClick={onContinueLocal}
                  >
                    Entrar sin conexión
                  </button>
                </div>
              </details>
            )}
          </div>
        )}

        {mode === 'profile_error' && (
          <div className="form-stack">
            <div className="banner danger" role="alert">
              <IconAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                <strong>No se pudo verificar tu perfil.</strong>{' '}
                {error || 'Revisa tu conexión e intenta de nuevo.'}
              </span>
            </div>
            {email && (
              <div className="card-elevated" style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                <strong>Correo:</strong> {email}
              </div>
            )}
            <button
              type="button"
              id="btn-retry-profile"
              className="btn btn-primary btn-block"
              onClick={() => onRetryProfile?.()}
            >
              Reintentar
            </button>
            {onContinueLocal && (
              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={onContinueLocal}
              >
                Usar modo sin conexión (no sincroniza)
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-block" onClick={onSignOut}>
              Cerrar sesión
            </button>
          </div>
        )}

        {mode === 'pending' && (
          <div className="form-stack">
            <div className="banner warn">
              <IconAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                <strong>Acceso pendiente de aprobación.</strong> El Jefe o Admin debe autorizar tu cuenta y asignar tu puesto antes de entrar.
              </span>
            </div>
            <div className="card-elevated" style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              <div><strong>Usuario:</strong> {profile?.displayName || 'Sin nombre'}</div>
              {email && <div style={{ marginTop: 3 }}><strong>Correo:</strong> {email}</div>}
            </div>
            <button type="button" className="btn btn-secondary btn-block" onClick={onSignOut}>
              Cerrar sesión
            </button>
          </div>
        )}

        {mode === 'off_shift' && (
          <div className="form-stack">
            <div className="banner warn">
              <IconAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                <strong>Fuera de turno hoy.</strong> Tu acceso está pausado hasta que el Jefe o Admin active tu turno.
              </span>
            </div>
            <div className="card-elevated" style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              <div><strong>Usuario:</strong> {profile?.displayName}</div>
              {email && <div style={{ marginTop: 3 }}><strong>Correo:</strong> {email}</div>}
            </div>
            <button type="button" className="btn btn-secondary btn-block" onClick={onSignOut}>
              Cerrar sesión
            </button>
          </div>
        )}

        {mode === 'revoked' && (
          <div className="form-stack">
            <div className="banner danger">
              <IconAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                <strong>Acceso desvinculado.</strong> Esta cuenta ya no tiene permiso en el negocio.
              </span>
            </div>
            <button type="button" className="btn btn-secondary btn-block" onClick={onSignOut}>
              Cambiar cuenta
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
