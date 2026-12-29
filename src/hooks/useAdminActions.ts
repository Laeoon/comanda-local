import type { Dispatch, SetStateAction } from 'react';
import { createDefaultMenuProducts } from '../data/menuCatalog.ts';
import { createEmptyState, createSeedState, serializeBackup } from '../data/storage.ts';
import {
  clearClosedTabsByDay,
  deleteOpenTabDoc,
  replaceAllMenuProducts,
  replaceCashFundsDocs,
  replaceCollectionDocs,
  saveAdminSecurityDoc,
  saveCashFundDoc,
  saveSettingsDoc,
  setOperationalStaffOffShift,
  updateUserProfileDoc,
} from '../firebase/db.ts';
import type {
  AppSettings,
  AppState,
  NavTab,
  OpenTab,
  RolePreviewMode,
  ShiftCashFund,
  UserProfile,
} from '../types.ts';
import { getLocalDayKey } from '../utils/format.ts';
import type { AppPermissions, ShowToastFn } from './actionTypes.ts';

interface UseAdminActionsParams {
  useCloud: boolean;
  permissions: AppPermissions;
  actorName: string;
  settings: AppSettings;
  openTabs: OpenTab[];
  cashFundsByDay: Record<string, ShiftCashFund>;
  teamUsers: UserProfile[];
  effectiveStateForAjustes: AppState;
  setLocalState: Dispatch<SetStateAction<AppState>>;
  setActiveNav: Dispatch<SetStateAction<NavTab>>;
  setRolePreview: Dispatch<SetStateAction<RolePreviewMode>>;
  setAdminPinUnlockedUid: Dispatch<SetStateAction<string | null>>;
  handleUpdateSettings: (partial: Partial<AppSettings>, toastMessage?: string) => void;
  handleSignOut: () => Promise<void>;
  showToast: ShowToastFn;
}

export function useAdminActions({
  useCloud,
  permissions,
  actorName,
  settings,
  openTabs,
  cashFundsByDay,
  teamUsers,
  effectiveStateForAjustes,
  setLocalState,
  setActiveNav,
  setRolePreview,
  setAdminPinUnlockedUid,
  handleUpdateSettings,
  handleSignOut,
  showToast,
}: UseAdminActionsParams) {
  // --- Team Management ---
  const handleUpdateTeamUser = (profile: UserProfile) => {
    if (!useCloud) return;
    void updateUserProfileDoc(profile)
      .then(() => showToast(`Permisos actualizados para ${profile.displayName}.`, 'success'))
      .catch(() => showToast('No se pudieron actualizar los permisos.', 'danger'));
  };

  const handleTurnOffAllStaffShift = async () => {
    if (!useCloud) return;
    try {
      const count = await setOperationalStaffOffShift(teamUsers);
      showToast(
        count > 0
          ? `Turno apagado para ${count} trabajador${count === 1 ? '' : 'es'}.`
          : 'No había personal operativo en turno.',
        'neutral',
      );
    } catch {
      showToast('No se pudo apagar el turno del equipo.', 'danger');
    }
  };

  const handleCloseShift = async (dayKey: string, turnOffStaff: boolean) => {
    const nowIso = new Date().toISOString();
    const baseFund = cashFundsByDay[dayKey] ?? settings.defaultCashFund;
    const stampedFund: ShiftCashFund = {
      usd: baseFund.usd,
      bs: baseFund.bs,
      closedAt: nowIso,
      closedByName: actorName,
    };

    if (useCloud) {
      if (permissions.isAdmin) {
        try {
          await saveCashFundDoc(dayKey, stampedFund);
        } catch {
          showToast('No se pudo marcar el turno como cerrado.', 'danger');
        }
      }
      if (turnOffStaff && permissions.canManageTeam) {
        await handleTurnOffAllStaffShift();
      } else {
        showToast('Turno cerrado.', 'success');
      }
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        cashFundsByDay: {
          ...prev.cashFundsByDay,
          [dayKey]: stampedFund,
        },
      }));
      showToast('Turno cerrado.', 'success');
    }
  };

  const handleSaveAdminPin = (pin: string) => {
    const cleanPin = pin.trim();
    if (useCloud) {
      void saveAdminSecurityDoc(cleanPin)
        .then(() => {
          showToast(cleanPin ? 'PIN de Admin guardado.' : 'PIN de Admin desactivado.', 'success');
        })
        .catch(() => {
          showToast('No se pudo guardar el PIN de Admin.', 'danger');
        });
    } else {
      handleUpdateSettings(
        { adminPin: cleanPin || undefined },
        cleanPin ? 'PIN de Admin guardado.' : 'PIN de Admin desactivado.',
      );
    }
  };

  // --- Cash Register Cleanup ---
  const handleClearToday = (dayKey: string) => {
    if (useCloud && !permissions.isAdmin) return;
    if (useCloud) {
      void clearClosedTabsByDay(dayKey)
        .then(() => showToast('Cuentas de hoy eliminadas del historial.', 'neutral'))
        .catch(() => showToast('No se pudo limpiar el turno.', 'danger'));
    } else {
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        closedTabs: prev.closedTabs.filter((t) => t.dayKey !== dayKey),
      }));
      showToast('Cuentas de hoy eliminadas del historial.', 'neutral');
    }
  };

  const handleClearAllHistory = () => {
    if (useCloud && !permissions.isAdmin) return;
    if (useCloud) {
      void clearClosedTabsByDay()
        .then(() => showToast('Historial de caja limpiado.', 'neutral'))
        .catch(() => showToast('No se pudo limpiar el historial.', 'danger'));
    } else {
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        closedTabs: [],
      }));
      showToast('Historial de caja limpiado.', 'neutral');
    }
  };

  // --- Backup Export / Import / Reset ---
  const handleExportBackup = () => {
    const json = serializeBackup(effectiveStateForAjustes);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `comanda-local-respaldo-${getLocalDayKey()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('Respaldo exportado.', 'success');
  };

  const handleImportState = (nextState: AppState) => {
    if (useCloud && !permissions.isAdmin) return;
    if (useCloud) {
      const tasks: Array<Promise<unknown>> = [
        saveSettingsDoc(nextState.settings),
        replaceAllMenuProducts(nextState.products),
        replaceCollectionDocs('openTabs', nextState.openTabs),
        replaceCollectionDocs('closedTabs', nextState.closedTabs),
        replaceCashFundsDocs(nextState.cashFundsByDay),
      ];
      void Promise.all(tasks)
        .then(() => showToast('Respaldo importado.', 'success'))
        .catch(() => showToast('Algunos datos del respaldo no se pudieron guardar.', 'danger'));
    } else {
      setLocalState({
        ...nextState,
        updatedAt: new Date().toISOString(),
      });
      showToast('Respaldo importado.', 'success');
    }
  };

  const handleLoadMenuOnly = () => {
    if (useCloud && !permissions.isAdmin) return;
    const menu = createDefaultMenuProducts();
    if (useCloud) {
      void replaceAllMenuProducts(menu)
        .then(() => {
          setActiveNav('inventario');
          showToast(`Menú cargado (${menu.length} productos).`, 'success');
        })
        .catch(() => showToast('No se pudo cargar el menú.', 'danger'));
    } else {
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: menu,
      }));
      setActiveNav('inventario');
      showToast(`Menú cargado (${menu.length} productos).`, 'success');
    }
  };

  const handleResetDemo = () => {
    if (useCloud && !permissions.isAdmin) return;
    const seed = createSeedState();
    if (useCloud) {
      void replaceAllMenuProducts(seed.products)
        .then(() => {
          setActiveNav('mesas');
          showToast('Menú inicial cargado.', 'success');
        })
        .catch(() => showToast('No se pudo cargar el menú inicial.', 'danger'));
    } else {
      setLocalState({
        ...seed,
        settings: {
          ...seed.settings,
          theme: settings.theme,
          shiftCutoffHour: settings.shiftCutoffHour,
        },
      });
      setActiveNav('mesas');
      showToast('Menú inicial cargado.', 'success');
    }
  };

  const handleFactoryReset = () => {
    if (useCloud && !permissions.isAdmin) return;
    if (useCloud) {
      void Promise.all([
        replaceAllMenuProducts([]),
        clearClosedTabsByDay(),
        ...openTabs.map((t) => deleteOpenTabDoc(t.id)),
      ])
        .then(() => {
          setActiveNav('comanda');
          showToast('Datos borrados.', 'neutral');
        })
        .catch(() => showToast('No se pudieron borrar todos los datos.', 'danger'));
    } else {
      const clean = createEmptyState(
        settings.bcvRate,
        settings.businessName,
        settings.theme,
        settings.shiftCutoffHour,
      );
      setLocalState(clean);
      setActiveNav('comanda');
      showToast('Datos borrados.', 'neutral');
    }
  };

  const handleSignOutClean = () => {
    setRolePreview('actual');
    setAdminPinUnlockedUid(null);
    void handleSignOut().catch(() => {
      showToast('No se pudo cerrar sesión.', 'danger');
    });
  };

  return {
    handleUpdateTeamUser,
    handleTurnOffAllStaffShift,
    handleCloseShift,
    handleSaveAdminPin,
    handleClearToday,
    handleClearAllHistory,
    handleExportBackup,
    handleImportState,
    handleLoadMenuOnly,
    handleResetDemo,
    handleFactoryReset,
    handleSignOutClean,
  };
}
