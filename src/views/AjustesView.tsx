import { useRef, useState, type ReactNode } from 'react';
import { BottomSheet } from '../components/BottomSheet';
import { IconCheck, IconDownload, IconTrash, IconUpload } from '../components/Icons';
import { validateAndMigrateState } from '../data/storage.ts';
import type { AppSettings, AppState, PaymentChannelConfig, ThemeMode } from '../types.ts';
import { createDefaultPaymentChannels } from '../types.ts';
import {
  formatBs,
  formatRate,
  formatShortDate,
  parseDecimalInput,
  round2,
} from '../utils/format.ts';
import {
  DEFAULT_PRIVACY_AUTO_HIDE_MINUTES,
  type PrivacyAutoHideMinutes,
} from '../utils/privacy.ts';

interface AjustesViewProps {
  state: AppState;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  onUpdateSettings: (partial: Partial<AppSettings>, toastMessage?: string) => void;
  onExportBackup: () => void;
  onImportState: (nextState: AppState) => void;
  onLoadMenuOnly: () => void;
  onResetDemo: () => void;
  onFactoryReset: () => void;
  teamSection?: ReactNode;
  authSection?: ReactNode;
  sidebarCompact?: boolean;
  onChangeSidebarCompact?: (compact: boolean) => void;
  privacyAutoHideMinutes?: PrivacyAutoHideMinutes;
  onChangePrivacyAutoHideMinutes?: (minutes: PrivacyAutoHideMinutes) => void;
  onOpenQrMenu?: () => void;
  onSyncV2Catalog?: () => void;
  hasPendingV2Upgrade?: boolean;
}

export function AjustesView({
  state,
  canInstallPwa,
  onInstallPwa,
  onUpdateSettings,
  onExportBackup,
  onImportState,
  onLoadMenuOnly,
  onResetDemo,
  onFactoryReset,
  teamSection,
  authSection,
  sidebarCompact = false,
  onChangeSidebarCompact,
  privacyAutoHideMinutes = DEFAULT_PRIVACY_AUTO_HIDE_MINUTES,
  onChangePrivacyAutoHideMinutes,
  onOpenQrMenu,
  onSyncV2Catalog,
  hasPendingV2Upgrade = false,
}: AjustesViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [draftRate, setDraftRate] = useState<string | null>(null);
  const [draftBusinessName, setDraftBusinessName] = useState<string | null>(null);
  const [rateError, setRateError] = useState('');

  const [channelDrafts, setChannelDrafts] = useState<Record<string, string>>({});

  const [pendingImport, setPendingImport] = useState<AppState | null>(null);
  const [importError, setImportError] = useState('');

  const [resetMode, setResetMode] = useState<'seed' | 'empty' | null>(null);

  const rateRaw = draftRate ?? state.settings.bcvRate.toFixed(2);
  const businessName = draftBusinessName ?? state.settings.businessName;

  const parsedRate = parseDecimalInput(rateRaw);
  const isRateValid = Number.isFinite(parsedRate) && parsedRate > 0;

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRateValid) {
      setRateError('Ingresa una tasa mayor a 0.');
      return;
    }
    const cleanRate = round2(parsedRate);
    const cleanName = businessName.trim() || 'Comanda Local';
    onUpdateSettings(
      {
        bcvRate: cleanRate,
        bcvUpdatedAt: new Date().toISOString(),
        businessName: cleanName,
      },
      'Ajustes guardados.',
    );
    setDraftRate(null);
    setDraftBusinessName(null);
    setRateError('');
  };

  const handleThemeChange = (theme: ThemeMode) => {
    if (theme === state.settings.theme) return;
    onUpdateSettings(
      { theme },
      theme === 'caribe_dark' ? 'Tema oscuro.' : 'Tema claro.',
    );
  };

  const handleToggleChannel = (channel: PaymentChannelConfig) => {
    const enabledCount = state.settings.paymentChannels.filter((c) => c.enabled).length;
    if (channel.enabled && enabledCount <= 1) {
      return;
    }
    const nextChannels = state.settings.paymentChannels.map((c) =>
      c.id === channel.id ? { ...c, enabled: !c.enabled } : c,
    );
    onUpdateSettings(
      { paymentChannels: nextChannels },
      `${channel.label}: ${channel.enabled ? 'desactivado' : 'activado'}`,
    );
  };

  const handleRenameChannelCommit = (channel: PaymentChannelConfig) => {
    const raw = channelDrafts[channel.id];
    if (raw === undefined) return;
    const trimmed = raw.trim();
    setChannelDrafts((prev) => {
      const next = { ...prev };
      delete next[channel.id];
      return next;
    });
    if (!trimmed || trimmed === channel.label) return;
    const nextChannels = state.settings.paymentChannels.map((c) =>
      c.id === channel.id ? { ...c, label: trimmed } : c,
    );
    onUpdateSettings({ paymentChannels: nextChannels }, `Canal actualizado: ${trimmed}.`);
  };

  const handleRestoreDefaultChannels = () => {
    setChannelDrafts({});
    onUpdateSettings(
      { paymentChannels: createDefaultPaymentChannels() },
      'Canales restaurados.',
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError('');
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const result = validateAndMigrateState(parsed);
      if (!result.ok) {
        setImportError('Archivo de respaldo inválido.');
        return;
      }
      setPendingImport(result.state);
    } catch {
      setImportError('No se pudo leer el archivo.');
    }
  };

  return (
    <div className="view-section">
      <div className="section-header">
        <h2 className="section-title">Ajustes</h2>
      </div>

      <div className="ajustes-workspace">
        <div className="ajustes-col">
          {/* Tasa BCV & Negocio */}
          <form className="card form-stack" onSubmit={handleSaveSettings}>
            <div className="field-group">
              <label className="field-label" htmlFor="settings-bcv-rate">
                Tasa BCV
              </label>
              <input
                id="settings-bcv-rate"
                type="text"
                inputMode="decimal"
                className="field-input tabular"
                value={rateRaw}
                onChange={(e) => {
                  setDraftRate(e.target.value);
                  setRateError('');
                }}
                placeholder="52.40"
              />
              <span className="field-hint">
                Actualizada: {formatShortDate(state.settings.bcvUpdatedAt)}
              </span>
              {rateError && <span className="field-error">{rateError}</span>}
            </div>

            {isRateValid && (
              <div className="card-elevated tabular" style={{ padding: '10px 12px' }}>
                <div className="kv-row" style={{ paddingTop: 0 }}>
                  <span className="kv-label">$1.00</span>
                  <span className="kv-value">{formatBs(parsedRate)}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-label">$5.00</span>
                  <span className="kv-value">{formatBs(parsedRate * 5)}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-label">$20.00</span>
                  <span className="kv-value">{formatBs(parsedRate * 20)}</span>
                </div>
              </div>
            )}

            <div className="field-group">
              <label className="field-label" htmlFor="settings-business-name">
                Negocio
              </label>
              <input
                id="settings-business-name"
                type="text"
                className="field-input"
                value={businessName}
                onChange={(e) => setDraftBusinessName(e.target.value)}
                maxLength={36}
                placeholder="Comanda Local"
              />
            </div>

            <button type="submit" id="btn-save-settings" className="btn btn-primary btn-block">
              <IconCheck size={18} />
              <span>Guardar</span>
            </button>
          </form>

          {/* Tema */}
          <section className="card form-stack" aria-label="Tema">
            <h3 className="section-title" style={{ fontSize: '0.96rem' }}>
              Tema
            </h3>

            <div className="segmented" role="radiogroup" aria-label="Tema">
              <button
                type="button"
                role="radio"
                id="theme-caribe-dark"
                aria-checked={state.settings.theme === 'caribe_dark'}
                className={`segmented-btn ${state.settings.theme === 'caribe_dark' ? 'active' : ''}`}
                onClick={() => handleThemeChange('caribe_dark')}
              >
                Oscuro
              </button>
              <button
                type="button"
                role="radio"
                id="theme-caribe-light"
                aria-checked={state.settings.theme === 'caribe_light'}
                className={`segmented-btn ${state.settings.theme === 'caribe_light' ? 'active' : ''}`}
                onClick={() => handleThemeChange('caribe_light')}
              >
                Claro
              </button>
            </div>

            {onChangeSidebarCompact && (
              <div className="field-group desktop-only-stack" style={{ marginTop: 4 }}>
                <span className="field-label">Barra lateral</span>
                <div className="segmented" role="radiogroup" aria-label="Estilo de barra lateral">
                  <button
                    type="button"
                    role="radio"
                    id="sidebar-mode-full"
                    aria-checked={!sidebarCompact}
                    className={`segmented-btn ${!sidebarCompact ? 'active' : ''}`}
                    onClick={() => {
                      if (sidebarCompact) onChangeSidebarCompact(false);
                    }}
                  >
                    Completa
                  </button>
                  <button
                    type="button"
                    role="radio"
                    id="sidebar-mode-compact"
                    aria-checked={Boolean(sidebarCompact)}
                    className={`segmented-btn ${sidebarCompact ? 'active' : ''}`}
                    onClick={() => {
                      if (!sidebarCompact) onChangeSidebarCompact(true);
                    }}
                  >
                    Solo íconos
                  </button>
                </div>
              </div>
            )}

            {onChangePrivacyAutoHideMinutes && (
              <div className="field-group" style={{ marginTop: 4 }}>
                <span className="field-label">Ocultar montos (**) por inactividad</span>
                <div
                  className="segmented cols-4"
                  role="radiogroup"
                  aria-label="Tiempo para ocultar montos por inactividad"
                >
                  {([2, 5, 10, 0] as PrivacyAutoHideMinutes[]).map((minutes) => {
                    const active = privacyAutoHideMinutes === minutes;
                    return (
                      <button
                        key={minutes}
                        type="button"
                        role="radio"
                        id={`privacy-autohide-${minutes}`}
                        aria-checked={active}
                        className={`segmented-btn ${active ? 'active' : ''}`}
                        onClick={() => {
                          if (!active) onChangePrivacyAutoHideMinutes(minutes);
                        }}
                      >
                        {minutes === 0 ? 'Manual' : `${minutes} min`}
                      </button>
                    );
                  })}
                </div>
                <span className="field-hint">Solo en este dispositivo.</span>
              </div>
            )}
          </section>

          {/* Corte de turno (jornada nocturna) */}
          <section className="card form-stack" aria-label="Corte de turno">
            <h3 className="section-title" style={{ fontSize: '0.96rem' }}>
              Corte de turno
            </h3>

            <div className="segmented cols-4" role="radiogroup" aria-label="Hora de corte de turno">
              {[0, 4, 6, 8].map((hour) => {
                const active = state.settings.shiftCutoffHour === hour;
                return (
                  <button
                    key={hour}
                    type="button"
                    role="radio"
                    id={`shift-cutoff-${hour}`}
                    aria-checked={active}
                    className={`segmented-btn tabular ${active ? 'active' : ''}`}
                    onClick={() => {
                      if (active) return;
                      onUpdateSettings(
                        { shiftCutoffHour: hour },
                        `Corte de turno: ${hour === 0 ? '12:00 AM' : `${hour}:00 AM`}.`,
                      );
                    }}
                  >
                    {hour === 0 ? '12 AM' : `${hour} AM`}
                  </button>
                );
              })}
            </div>

            <span className="field-hint">
              {state.settings.shiftCutoffHour === 0
                ? 'Cada turno corta a medianoche.'
                : `Las ventas antes de las ${state.settings.shiftCutoffHour}:00 AM quedan en el turno de la noche anterior.`}
            </span>
          </section>

          {onOpenQrMenu && (
            <section className="card form-stack" aria-label="Menú por QR">
              <div className="section-header">
                <div>
                  <h3 className="section-title" style={{ fontSize: '0.96rem' }}>
                    Menú por QR
                  </h3>
                  <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Carta pública en vivo con precios $ y Bs. Oculta productos apagados automáticamente.
                  </p>
                </div>
              </div>
              <button
                type="button"
                id="btn-ajustes-open-qr"
                className="btn btn-primary btn-block"
                onClick={onOpenQrMenu}
              >
                Abrir / Imprimir QR del Menú
              </button>
            </section>
          )}

          {onSyncV2Catalog && (
            <section className="card form-stack" aria-label="Tobos e insumos base">
              <div className="section-header">
                <div>
                  <h3 className="section-title" style={{ fontSize: '0.96rem' }}>
                    Tobos por rondas e insumos base
                  </h3>
                  <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Crea Tobo x10 ($12), activa rondas en Solera Verde ($14), apaga tobos viejos
                    y carga insumos editables de Cocina y Barra (sin borrar historial).
                  </p>
                </div>
              </div>
              <button
                type="button"
                id="btn-ajustes-sync-v2"
                className={`btn btn-block ${hasPendingV2Upgrade ? 'btn-primary' : 'btn-secondary'}`}
                onClick={onSyncV2Catalog}
              >
                {hasPendingV2Upgrade
                  ? 'Cargar Tobos e insumos base ahora'
                  : 'Verificar / actualizar Tobos e insumos base'}
              </button>
            </section>
          )}

          {authSection}
          {teamSection}
        </div>

        <div className="ajustes-col">
          {/* Canales de pago */}
          <section className="card form-stack" aria-label="Canales de pago">
        <div className="section-header">
          <h3 className="section-title" style={{ fontSize: '0.96rem' }}>
            Canales de pago
          </h3>
          <button
            type="button"
            id="btn-restore-channels"
            className="btn btn-ghost btn-xs"
            onClick={handleRestoreDefaultChannels}
          >
            Restaurar
          </button>
        </div>

        <div id="settings-channels-list">
          {state.settings.paymentChannels.map((ch) => {
            const val = channelDrafts[ch.id] ?? ch.label;
            return (
              <div key={ch.id} className="channel-config-row">
                <input
                  id={`channel-name-${ch.id}`}
                  type="text"
                  className="field-input"
                  style={{ minHeight: 38, fontSize: '0.88rem', padding: '0 10px' }}
                  value={val}
                  maxLength={28}
                  onChange={(e) =>
                    setChannelDrafts((prev) => ({ ...prev, [ch.id]: e.target.value }))
                  }
                  onBlur={() => handleRenameChannelCommit(ch)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  aria-label={`Nombre del canal ${ch.label}`}
                />
                <span className="status-pill neutral" style={{ flexShrink: 0 }}>
                  {ch.nativeCurrency === 'USD' ? '$' : 'Bs'}
                </span>
                <button
                  type="button"
                  id={`channel-toggle-${ch.id}`}
                  className={`toggle-pill ${ch.enabled ? 'on' : ''}`}
                  onClick={() => handleToggleChannel(ch)}
                  aria-pressed={ch.enabled}
                >
                  {ch.enabled ? 'ON' : 'OFF'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Respaldo */}
      <section className="card form-stack" aria-label="Respaldo">
        <h3 className="section-title" style={{ fontSize: '0.96rem' }}>
          Respaldo
        </h3>

        {importError && <div className="banner danger">{importError}</div>}

        <div className="form-row-2">
          <button
            type="button"
            id="btn-export-json"
            className="btn btn-primary"
            onClick={onExportBackup}
          >
            <IconDownload size={18} />
            <span>Exportar</span>
          </button>

          <button
            type="button"
            id="btn-import-json"
            className="btn btn-secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            <IconUpload size={18} />
            <span>Importar</span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          id="import-json-input"
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />

        {canInstallPwa && (
          <button
            type="button"
            id="btn-install-app"
            className="btn btn-secondary btn-block"
            onClick={onInstallPwa}
          >
            Instalar en pantalla de inicio
          </button>
        )}
      </section>

      {/* Datos */}
      <section className="card form-stack" aria-label="Datos">
        <h3 className="section-title" style={{ fontSize: '0.96rem' }}>
          Datos
        </h3>

        <div className="form-row-2">
          <button
            type="button"
            id="btn-reset-demo"
            className="btn btn-secondary btn-sm"
            onClick={() => setResetMode('seed')}
          >
            Cargar menú
          </button>
          <button
            type="button"
            id="btn-factory-reset"
            className="btn btn-danger btn-sm"
            onClick={() => setResetMode('empty')}
          >
            <IconTrash size={15} />
            <span>Borrar todo</span>
          </button>
        </div>
      </section>
        </div>
      </div>

      {/* Import Confirmation Sheet */}
      <BottomSheet
        open={Boolean(pendingImport)}
        title="Importar respaldo"
        onClose={() => setPendingImport(null)}
        id="import-confirm-sheet"
      >
        {pendingImport && (
          <div className="form-stack">
            <div className="banner warn">
              <span>Esto reemplazará los datos actuales.</span>
            </div>

            <div className="card-elevated tabular" style={{ padding: '10px 12px' }}>
              <div className="kv-row" style={{ paddingTop: 0 }}>
                <span className="kv-label">Tasa BCV</span>
                <span className="kv-value">Bs {formatRate(pendingImport.settings.bcvRate)}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">Productos</span>
                <span className="kv-value">{pendingImport.products.length}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">Cuentas abiertas</span>
                <span className="kv-value">{pendingImport.openTabs.length}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">Cuentas cerradas</span>
                <span className="kv-value">{pendingImport.closedTabs.length}</span>
              </div>
            </div>

            <div className="form-row-2">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setPendingImport(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                id="btn-confirm-import"
                className="btn btn-primary"
                onClick={() => {
                  onImportState(pendingImport);
                  setPendingImport(null);
                }}
              >
                Importar
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Reset / Menu Load Confirmation Sheet */}
      <BottomSheet
        open={resetMode !== null}
        title={resetMode === 'seed' ? 'Cargar menú' : 'Borrar todo'}
        onClose={() => setResetMode(null)}
        id="reset-confirm-sheet"
      >
        {resetMode === 'seed' ? (
          <div className="form-stack">
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.94rem' }}>
              Carga los 56 productos del menú con sus precios actuales. Puedes conservar tu tasa BCV e historial de caja o reiniciar todo desde cero.
            </p>
            <button
              type="button"
              id="btn-confirm-load-menu-only"
              className="btn btn-primary btn-block"
              onClick={() => {
                onLoadMenuOnly();
                setResetMode(null);
              }}
            >
              <IconCheck size={18} />
              <span>Solo cargar menú (conservar caja)</span>
            </button>
            <button
              type="button"
              id="btn-confirm-reset"
              className="btn btn-secondary btn-block"
              onClick={() => {
                onResetDemo();
                setResetMode(null);
              }}
            >
              Reiniciar todo con el menú
            </button>
          </div>
        ) : (
          <div className="form-stack">
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.94rem' }}>
              Se borrarán productos, cuentas abiertas e historial de caja.
            </p>
            <div className="form-row-2">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setResetMode(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                id="btn-confirm-reset"
                className="btn btn-danger-solid"
                onClick={() => {
                  onFactoryReset();
                  setResetMode(null);
                }}
              >
                Confirmar
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
