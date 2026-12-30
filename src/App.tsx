import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BcvRateSheet } from './components/BcvRateSheet';
import { BottomSheet } from './components/BottomSheet';
import { BrandLogo } from './components/BrandLogo';
import { DetailedSaleSheet } from './components/DetailedSaleSheet';
import {
  IconBell,
  IconBox,
  IconCash,
  IconClipboard,
  IconGrid,
  IconPanelLeftClose,
  IconPanelLeftOpen,
  IconQueue,
  IconSettings,
} from './components/Icons';
import { ProductAvailabilitySheet } from './components/ProductAvailabilitySheet';
import { PublicMenuCuratorSheet } from './components/PublicMenuCuratorSheet';
import { QrMenuModal } from './components/QrMenuModal';
import { applyToboDeliveryRound } from './data/options.ts';
import { buildPublicMenuDocument } from './data/publicMenu.ts';
import { buildV2CatalogAndStockUpgrade } from './data/starterStock.ts';
import { loadState, saveState } from './data/storage.ts';
import {
  adjustProductsStockTx,
  saveCashFundDoc,
  savePendingToboDoc,
  savePublicMenuDoc,
  saveSettingsDoc,
  updateBcvRateDoc,
} from './firebase/db.ts';
import { useCloudSync } from './firebase/useCloudSync.ts';
import { useAdminActions } from './hooks/useAdminActions.ts';
import { useCheckoutActions } from './hooks/useCheckoutActions.ts';
import { useInventoryActions } from './hooks/useInventoryActions.ts';
import { useTabActions } from './hooks/useTabActions.ts';
import type {
  AppSettings,
  AppState,
  BossInboxItem,
  InboxArea,
  InternalConsumption,
  JuridicoCheck,
  NavTab,
  PaymentReceipt,
  PendingToboRecord,
  RolePreviewMode,
  ShiftCashFund,
  StationAlert,
  StockItem,
  ToboRoundBeer,
  UserProfile,
  WasteLog,
} from './types.ts';
import {
  countOperationalStaffOnShift,
  getEffectivePermissions,
  isCajaCapableProfile,
  isPureWaiter,
} from './types.ts';
import { getBackNavigationController } from './utils/backNavigation.ts';
import { formatRate, getBusinessDayKey, round2 } from './utils/format.ts';
import {
  buildAlertSnapshot,
  diffAlertSnapshots,
  isDesktopViewport,
  type LiveAlertEvent,
  type OperationalAlertSnapshot,
} from './utils/alerts.ts';
import {
  getNotificationPermission,
  isAlertsMuted,
  isWakeLockEnabled,
  playAlertSound,
  requestNotificationPermission,
  setAlertsMuted,
  setWakeLockEnabled,
  supportsWakeLock,
  triggerLiveAlert,
  unlockAlertAudio,
  vibrateAlert,
} from './utils/sound.ts';
import {
  getPrivacyAutoHideMs,
  loadPrivacyAutoHideMinutes,
  savePrivacyAutoHideMinutes,
  shouldAutoHideAmounts,
  type AmountVisibilityMode,
  type PrivacyAutoHideMinutes,
} from './utils/privacy.ts';
import { AuthGateView } from './views/AuthGateView';
import { BossInboxSheet } from './views/BossInboxSheet';
import { MesasView, type MesasStatusFilter } from './views/MesasView';

const AjustesView = lazy(() =>
  import('./views/AjustesView').then((m) => ({ default: m.AjustesView })),
);
const CajaView = lazy(() => import('./views/CajaView').then((m) => ({ default: m.CajaView })));
const ComandaView = lazy(() =>
  import('./views/ComandaView').then((m) => ({ default: m.ComandaView })),
);
const StationQueueView = lazy(() =>
  import('./views/StationQueueView').then((m) => ({ default: m.StationQueueView })),
);
const StockHubView = lazy(() =>
  import('./views/StockHubView').then((m) => ({ default: m.StockHubView })),
);
const TeamManageSection = lazy(() =>
  import('./views/TeamManageSection').then((m) => ({ default: m.TeamManageSection })),
);

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface ToastState {
  message: string;
  tone: 'success' | 'warn' | 'danger' | 'neutral';
  undoAction?: () => void;
}

const SIDEBAR_COMPACT_KEY = 'comanda_local_sidebar_compact_v1';
const MESAS_FILTER_KEY = 'comanda_local_mesas_filter_v1';
const CAJA_DEVICE_KEY = 'comanda_local_caja_device_v1';

function readInitialMesasFilter(): MesasStatusFilter {
  try {
    const stored = window.sessionStorage.getItem(MESAS_FILTER_KEY);
    if (stored === 'all' || stored === 'open' || stored === 'paid' || stored === 'detailed') {
      return stored;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'open';
}

const ROLE_PREVIEW_OPTIONS: Array<{ id: RolePreviewMode; label: string; desc: string }> = [
  { id: 'actual', label: 'Todos mis permisos', desc: 'Vista completa según tu cuenta' },
  { id: 'mesero', label: 'Mesero', desc: 'Toma rondas, separa cuentas, sin cobrar' },
  { id: 'mesero_soft', label: 'Mesero + Cobro', desc: 'Toma rondas, cobra y Detallado (sin Caja)' },
  { id: 'bartender', label: 'Bartender', desc: 'Cola de barra, botellas y empaques' },
  { id: 'cocinero', label: 'Cocinero', desc: 'Cola de cocina, stock cocina y empaques' },
  { id: 'cajero', label: 'Cajero', desc: 'Mesas, cobros, Detallado y cierre de Caja' },
];

const LOCAL_OWNER_PROFILE: UserProfile = {
  uid: 'local',
  displayName: 'Local',
  status: 'approved',
  onShift: true,
  isOwner: true,
  isAdmin: true,
  stations: {
    mesero: true,
    bartender: true,
    cocinero: true,
    cajeroSoft: true,
    cajeroFull: true,
  },
  createdAt: '',
  updatedAt: '',
};

export default function App() {
  const {
    firebaseUser,
    authLoading,
    authBusy,
    authError,
    userProfile,
    profileLoading,
    isAuthorizedInCloud,
    cloud,
    handleSignInGoogle,
    handleSignOut,
    retryProfile,
    loadAllClosedTabs,
  } = useCloudSync();

  const readLocalJson = <T,>(key: string, fallback: T): T => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  };

  const [localFallbackMode, setLocalFallbackMode] = useState(false);
  const [localState, setLocalState] = useState<AppState>(() => loadState());
  const [localStockItems, setLocalStockItems] = useState<StockItem[]>(() =>
    readLocalJson<StockItem[]>('comanda_local_stock_items_v1', []),
  );
  const [localWasteLogs, setLocalWasteLogs] = useState<WasteLog[]>(() =>
    readLocalJson<WasteLog[]>('comanda_local_waste_logs_v1', []),
  );
  const [localInternalConsumption, setLocalInternalConsumption] = useState<InternalConsumption[]>(
    () => readLocalJson<InternalConsumption[]>('comanda_local_internal_v1', []),
  );
  const [localBossInbox, setLocalBossInbox] = useState<BossInboxItem[]>(() =>
    readLocalJson<BossInboxItem[]>('comanda_local_boss_inbox_v1', []),
  );
  const [localReceipts, setLocalReceipts] = useState<Record<string, PaymentReceipt>>({});
  const [localJuridicoChecks, setLocalJuridicoChecks] = useState<Record<string, JuridicoCheck>>(
    () => readLocalJson<Record<string, JuridicoCheck>>('comanda_local_juridico_checks_v1', {}),
  );
  const [localPendingTobos, setLocalPendingTobos] = useState<PendingToboRecord[]>(() =>
    readLocalJson<PendingToboRecord[]>('comanda_local_pending_tobos_v1', []),
  );
  const [localStationAlerts, setLocalStationAlerts] = useState<StationAlert[]>([]);

  const [selectedTabId, setSelectedTabId] = useState<string | null>(() => localState.activeTabId);
  const [activeNav, setActiveNav] = useState<NavTab>('mesas');
  const [mesasFilter, setMesasFilter] = useState<MesasStatusFilter>(readInitialMesasFilter);
  const handleChangeMesasFilter = useCallback((next: MesasStatusFilter) => {
    setMesasFilter(next);
    try {
      window.sessionStorage.setItem(MESAS_FILTER_KEY, next);
    } catch {
      // Ignore storage write errors
    }
  }, []);
  const [rolePreview, setRolePreview] = useState<RolePreviewMode>('actual');
  const [rolePreviewOpen, setRolePreviewOpen] = useState(false);
  const [adminPinUnlockedUid, setAdminPinUnlockedUid] = useState<string | null>(null);
  const [adminPinSheetOpen, setAdminPinSheetOpen] = useState(false);
  const [adminPinInput, setAdminPinInput] = useState('');
  const [adminPinError, setAdminPinError] = useState('');

  const [bcvSheetOpen, setBcvSheetOpen] = useState(false);
  const [detailedSheetOpen, setDetailedSheetOpen] = useState(false);
  const [inboxSheetOpen, setInboxSheetOpen] = useState(false);
  const [availabilitySheetOpen, setAvailabilitySheetOpen] = useState(false);
  const [qrMenuOpen, setQrMenuOpen] = useState(false);
  const [publicMenuCuratorOpen, setPublicMenuCuratorOpen] = useState(false);
  const publicMenuHashRef = useRef('');
  const [alertsMutedState, setAlertsMutedState] = useState<boolean>(() => isAlertsMuted());
  const [recentAlerts, setRecentAlerts] = useState<LiveAlertEvent[]>([]);
  const [unreadAlertCount, setUnreadAlertCount] = useState(0);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    () => getNotificationPermission(),
  );
  const [wakeLockEnabled, setWakeLockEnabledState] = useState<boolean>(() => isWakeLockEnabled());
  const alertSnapshotRef = useRef<OperationalAlertSnapshot | null>(null);
  const inboxSheetOpenRef = useRef(false);
  const wakeLockSentinelRef = useRef<{ release: () => Promise<void> } | null>(null);
  const [sidebarCompact, setSidebarCompact] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COMPACT_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isCajaDevice, setIsCajaDevice] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(CAJA_DEVICE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [amountVisibility, setAmountVisibility] = useState<AmountVisibilityMode>('hidden');
  const [privacyAutoHideMinutes, setPrivacyAutoHideMinutes] = useState<PrivacyAutoHideMinutes>(
    () => loadPrivacyAutoHideMinutes(),
  );
  const [toast, setToast] = useState<ToastState | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [applyUpdateFn, setApplyUpdateFn] = useState<(() => void) | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const activeNavRef = useRef<NavTab>('mesas');
  const navFromPopRef = useRef(false);

  useEffect(() => {
    try {
      window.localStorage.setItem('comanda_local_stock_items_v1', JSON.stringify(localStockItems));
    } catch {
      // Ignore storage quota errors
    }
  }, [localStockItems]);

  useEffect(() => {
    try {
      window.localStorage.setItem('comanda_local_waste_logs_v1', JSON.stringify(localWasteLogs));
    } catch {
      // Ignore storage quota errors
    }
  }, [localWasteLogs]);

  useEffect(() => {
    try {
      window.localStorage.setItem('comanda_local_internal_v1', JSON.stringify(localInternalConsumption));
    } catch {
      // Ignore storage quota errors
    }
  }, [localInternalConsumption]);

  useEffect(() => {
    try {
      window.localStorage.setItem('comanda_local_boss_inbox_v1', JSON.stringify(localBossInbox));
    } catch {
      // Ignore storage quota errors
    }
  }, [localBossInbox]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        'comanda_local_pending_tobos_v1',
        JSON.stringify(localPendingTobos),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [localPendingTobos]);

  const useCloud = isAuthorizedInCloud && !localFallbackMode;
  const currentIsCajaCapable =
    useCloud && userProfile ? isCajaCapableProfile(userProfile) : null;
  const allowEmergencyLocal = currentIsCajaCapable ?? isCajaDevice;

  useEffect(() => {
    if (currentIsCajaCapable === null) return;
    try {
      if (currentIsCajaCapable) {
        window.localStorage.setItem(CAJA_DEVICE_KEY, '1');
      } else {
        window.localStorage.removeItem(CAJA_DEVICE_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [currentIsCajaCapable]);

  const settings = useMemo(
    () => (useCloud && cloud.settings ? cloud.settings : localState.settings),
    [useCloud, cloud.settings, localState.settings],
  );
  const products = useCloud ? cloud.products : localState.products;
  const openTabs = useCloud ? cloud.openTabs : localState.openTabs;
  const pendingTobos = useCloud ? cloud.pendingTobos : localPendingTobos;
  const closedTabs = useCloud ? cloud.closedTabs : localState.closedTabs;
  const cashFundsByDay = useCloud ? cloud.cashFundsByDay : localState.cashFundsByDay;
  const juridicoChecks = useCloud ? cloud.juridicoChecks : localJuridicoChecks;
  const stockItems = useCloud ? cloud.stockItems : localStockItems;
  const wasteLogs = useCloud ? cloud.wasteLogs : localWasteLogs;
  const internalConsumption = useCloud ? cloud.internalConsumption : localInternalConsumption;
  const bossInbox = useCloud ? cloud.bossInbox : localBossInbox;
  const stationAlerts = useCloud ? cloud.stationAlerts : localStationAlerts;

  const hasPendingV2Upgrade = useMemo(
    () => buildV2CatalogAndStockUpgrade(products, stockItems).hasPendingUpgrade,
    [products, stockItems],
  );

  const effectiveStateForAjustes: AppState = useMemo(
    () => ({
      schemaVersion: localState.schemaVersion,
      updatedAt: localState.updatedAt,
      settings,
      products,
      openTabs,
      closedTabs,
      cashFundsByDay,
      activeTabId: selectedTabId,
    }),
    [
      localState.schemaVersion,
      localState.updatedAt,
      settings,
      products,
      openTabs,
      closedTabs,
      cashFundsByDay,
      selectedTabId,
    ],
  );

  const actorUid = useCloud && userProfile ? userProfile.uid : 'local';
  const actorName = useCloud && userProfile ? userProfile.displayName : 'Local';

  const activeAdminPin = useCloud ? cloud.adminPin : (localState.settings.adminPin ?? '');

  const requiresAdminPin = Boolean(
    useCloud &&
      userProfile &&
      !userProfile.isOwner &&
      userProfile.isAdmin &&
      activeAdminPin.trim().length > 0,
  );
  const adminUnlocked = !requiresAdminPin || Boolean(firebaseUser && adminPinUnlockedUid === firebaseUser.uid);

  const canUseRolePreview = Boolean(
    !useCloud || (userProfile && (userProfile.isOwner || (userProfile.isAdmin && adminUnlocked))),
  );

  const permissions = useMemo(() => {
    if (!useCloud) {
      if (rolePreview === 'actual') return getEffectivePermissions(null);
      return getEffectivePermissions(LOCAL_OWNER_PROFILE, rolePreview, true);
    }
    return getEffectivePermissions(userProfile, rolePreview, adminUnlocked);
  }, [useCloud, userProfile, rolePreview, adminUnlocked]);

  const allowedNavs = useMemo<NavTab[]>(() => {
    const list: NavTab[] = [];
    if (permissions.canMesero || permissions.canCharge || permissions.canCajaFull) {
      list.push('mesas', 'comanda');
    }
    if (permissions.canCocinero || permissions.canBartender) {
      list.push('colas');
    }
    if (
      permissions.isAdmin ||
      permissions.canManageKitchenStock ||
      permissions.canManageBarStock ||
      permissions.canManageEmpaques
    ) {
      list.push('inventario');
    }
    if (permissions.canCajaFull) {
      list.push('caja');
    }
    list.push('ajustes');
    return list;
  }, [permissions]);

  const resolvedNav: NavTab = allowedNavs.includes(activeNav)
    ? activeNav
    : (allowedNavs[0] ?? 'mesas');

  const showToast = useCallback(
    (message: string, tone: ToastState['tone'] = 'neutral', undoAction?: () => void) => {
      setToast({ message, tone, undoAction });
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(
        () => {
          setToast(null);
        },
        undoAction ? 4800 : 2400,
      );
    },
    [],
  );

  const handleToggleAlertsMute = () => {
    const next = !alertsMutedState;
    setAlertsMuted(next);
    setAlertsMutedState(next);
    showToast(next ? 'Avisos silenciados en este dispositivo.' : 'Sonido y avisos activados.', 'neutral');
  };

  const handleEnableNotifications = async () => {
    unlockAlertAudio();
    const result = await requestNotificationPermission();
    setNotifPermission(result);
    if (result === 'granted') {
      showToast('Avisos fuera del navegador activados.', 'success');
    } else if (result === 'denied') {
      showToast('El navegador bloqueó los avisos.', 'danger');
    } else if (result === 'unsupported') {
      showToast('Este dispositivo no admite avisos del sistema.', 'warn');
    }
  };

  const handleTestAlert = () => {
    unlockAlertAudio();
    const desktop = isDesktopViewport();
    if (alertsMutedState) {
      showToast('Los avisos están silenciados. Actívalos primero.', 'warn');
      return;
    }
    triggerLiveAlert(
      {
        id: `test_${Date.now()}`,
        kind: desktop ? 'low_stock' : 'order_kitchen',
        title: desktop ? 'Aviso de prueba (5s)' : 'Alerta de prueba',
        body: desktop
          ? 'Así verás avisos de stock bajo o ítems apagados en PC.'
          : 'Sonido fuerte, vibración y aviso activo en este teléfono.',
        createdAt: new Date().toISOString(),
        urgent: !desktop,
      },
      { desktop },
    );
    showToast(desktop ? 'Alerta de prueba enviada (5s).' : 'Alerta de prueba enviada.', 'success');
  };

  const handleToggleWakeLock = () => {
    const next = !wakeLockEnabled;
    setWakeLockEnabled(next);
    setWakeLockEnabledState(next);
    showToast(
      next ? 'Pantalla encendida activa en este equipo.' : 'Bloqueo de pantalla normal.',
      'neutral',
    );
  };

  useEffect(() => {
    inboxSheetOpenRef.current = inboxSheetOpen;
  }, [inboxSheetOpen]);

  useEffect(() => {
    if (!useCloud || !cloud.ready || products.length === 0) return;
    const menuDoc = buildPublicMenuDocument(settings, products, stockItems);
    const sig = JSON.stringify({
      businessName: menuDoc.businessName,
      bcvRate: menuDoc.bcvRate,
      items: menuDoc.items,
    });
    if (sig === publicMenuHashRef.current) return;
    const timer = window.setTimeout(() => {
      publicMenuHashRef.current = sig;
      void savePublicMenuDoc(menuDoc).catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [useCloud, cloud.ready, settings, products, stockItems]);

  useEffect(() => {
    const onGesture = () => unlockAlertAudio();
    window.addEventListener('pointerdown', onGesture, { passive: true, once: true });
    window.addEventListener('keydown', onGesture, { passive: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, []);

  useEffect(() => {
    if (!wakeLockEnabled || !supportsWakeLock()) {
      const current = wakeLockSentinelRef.current;
      wakeLockSentinelRef.current = null;
      if (current) {
        void current.release().catch(() => undefined);
      }
      return;
    }
    let active = true;
    const requestLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (!nav.wakeLock) return;
        const sentinel = await nav.wakeLock.request('screen');
        if (!active) {
          void sentinel.release().catch(() => undefined);
          return;
        }
        wakeLockSentinelRef.current = sentinel;
      } catch {
        // Wake Lock may be rejected on low battery or unsupported browser state
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void requestLock();
      }
    };
    void requestLock();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      const current = wakeLockSentinelRef.current;
      wakeLockSentinelRef.current = null;
      if (current) {
        void current.release().catch(() => undefined);
      }
    };
  }, [wakeLockEnabled]);

  useEffect(() => {
    if (!useCloud || !cloud.ready) {
      alertSnapshotRef.current = null;
      return;
    }
    const nextSnap = buildAlertSnapshot(
      openTabs,
      products,
      stockItems,
      bossInbox,
      stationAlerts,
    );
    if (alertSnapshotRef.current === null) {
      alertSnapshotRef.current = nextSnap;
      return;
    }
    const events = diffAlertSnapshots({
      prev: alertSnapshotRef.current,
      next: nextSnap,
      openTabs,
      products,
      stockItems,
      bossInbox,
      stationAlerts,
      permissions,
      actorUid,
      nowIso: new Date().toISOString(),
    });
    alertSnapshotRef.current = nextSnap;
    if (events.length === 0) return;

    const desktop = isDesktopViewport();
    const timerId = window.setTimeout(() => {
      setRecentAlerts((prev) => [...events, ...prev].slice(0, 20));
      if (!inboxSheetOpenRef.current) {
        setUnreadAlertCount((c) => c + events.length);
      }
    }, 0);

    for (const evt of events) {
      triggerLiveAlert(evt, { desktop });
      if (
        desktop &&
        (evt.kind === 'item_disabled' ||
          evt.kind === 'low_stock' ||
          evt.kind === 'station_cancel' ||
          evt.kind === 'station_waste')
      ) {
        showToast(
          `${evt.title}: ${evt.body}`,
          evt.kind === 'station_waste'
            ? 'danger'
            : evt.kind === 'item_disabled' || evt.kind === 'station_cancel'
              ? 'warn'
              : 'neutral',
        );
      }
    }

    return () => window.clearTimeout(timerId);
  }, [
    useCloud,
    cloud.ready,
    openTabs,
    products,
    stockItems,
    bossInbox,
    stationAlerts,
    permissions,
    actorUid,
    showToast,
  ]);

  const handleChangePrivacyAutoHideMinutes = (minutes: PrivacyAutoHideMinutes) => {
    setPrivacyAutoHideMinutes(minutes);
    savePrivacyAutoHideMinutes(minutes);
    showToast(
      minutes === 0
        ? 'Montos: ocultado manual en este dispositivo.'
        : `Montos: se ocultan tras ${minutes} min de inactividad.`,
      'neutral',
    );
  };

  useEffect(() => {
    const timeoutMs = getPrivacyAutoHideMs(privacyAutoHideMinutes);
    if (amountVisibility === 'hidden' || timeoutMs === null) {
      return;
    }

    let lastActivityAt = Date.now();
    let timerId: number | null = null;

    const scheduleHide = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      timerId = window.setTimeout(() => {
        setAmountVisibility('hidden');
      }, timeoutMs);
    };

    const handleActivity = () => {
      lastActivityAt = Date.now();
      scheduleHide();
    };

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        shouldAutoHideAmounts(amountVisibility, lastActivityAt, Date.now(), timeoutMs)
      ) {
        setAmountVisibility('hidden');
      }
    };

    scheduleHide();
    window.addEventListener('pointerdown', handleActivity, { passive: true });
    window.addEventListener('keydown', handleActivity, { passive: true });
    window.addEventListener('touchstart', handleActivity, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      window.removeEventListener('pointerdown', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('touchstart', handleActivity);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [amountVisibility, privacyAutoHideMinutes]);

  const handleSetSidebarCompact = (compact: boolean, showFeedback = false) => {
    setSidebarCompact(compact);
    try {
      window.localStorage.setItem(SIDEBAR_COMPACT_KEY, compact ? '1' : '0');
    } catch {
      // Ignore storage quota errors
    }
    if (showFeedback) {
      showToast(compact ? 'Barra lateral: solo íconos.' : 'Barra lateral completa.', 'neutral');
    }
  };

  useEffect(() => {
    activeNavRef.current = resolvedNav;
  }, [resolvedNav]);

  // Synchronize hardware/gesture Back button on mobile & installed PWAs
  useEffect(() => {
    const controller = getBackNavigationController();
    if (!controller) return;
    return controller.init('mesas', {
      onNavChange: (nav) => {
        if (nav !== activeNavRef.current) {
          navFromPopRef.current = true;
          setActiveNav(nav);
        }
      },
      onExitHint: () => {
        showToast('Toca atrás otra vez para salir', 'neutral');
      },
    });
  }, [showToast]);

  useEffect(() => {
    if (navFromPopRef.current) {
      navFromPopRef.current = false;
      return;
    }
    getBackNavigationController()?.syncNav(resolvedNav);
  }, [resolvedNav]);

  // Listen for new deployed app version ready to activate
  useEffect(() => {
    const onUpdateAvailable = (event: Event) => {
      const detail = (event as CustomEvent<{ applyUpdate?: () => void }>).detail;
      if (typeof detail?.applyUpdate === 'function') {
        setApplyUpdateFn(() => detail.applyUpdate!);
      }
    };
    window.addEventListener('comanda:update-available', onUpdateAvailable);
    return () => window.removeEventListener('comanda:update-available', onUpdateAvailable);
  }, []);

  // Sync theme attribute & mobile browser theme-color
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        settings.theme === 'caribe_light' ? '#efece3' : '#091412',
      );
    }
  }, [settings.theme]);

  // Persist local fallback state cleanly
  useEffect(() => {
    const ok = saveState(localState);
    if (!ok) {
      const id = window.setTimeout(() => {
        showToast('Memoria llena: exporta un respaldo.', 'danger');
      }, 0);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [localState, showToast]);

  // Listen for install prompt
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      showToast('Comanda Local instalada.', 'success');
    }
    setInstallPrompt(null);
  };

  // Counts for badges
  const lowOrOutStockCount = useMemo(
    () =>
      products.filter((p) => p.stock <= p.stockMinimo || p.available === false).length +
      stockItems.filter((s) => s.stock <= s.stockMinimo || !s.available).length,
    [products, stockItems],
  );
  const outStockCount = useMemo(
    () =>
      products.filter((p) => p.stock === 0 || p.available === false).length +
      stockItems.filter((s) => s.stock === 0 || !s.available).length,
    [products, stockItems],
  );
  const openDebtCount = useMemo(
    () => closedTabs.filter((t) => t.status === 'debt').length,
    [closedTabs],
  );
  const activeOperationalStaffCount = useMemo(
    () => (useCloud ? countOperationalStaffOnShift(cloud.teamUsers) : 0),
    [useCloud, cloud.teamUsers],
  );

  const pendingQueueCount = useMemo(() => {
    let count = 0;
    for (const tab of openTabs) {
      for (const item of tab.items) {
        const status = item.prepStatus ?? 'pending';
        if (status === 'delivered') continue;
        const isKitchen = item.station === 'cocina';
        if (isKitchen && permissions.canCocinero) {
          count += 1;
        } else if (!isKitchen && permissions.canBartender && !item.isQuickBeer) {
          count += 1;
        }
      }
    }
    return count;
  }, [openTabs, permissions.canCocinero, permissions.canBartender]);

  const openBossInboxCount = useMemo(
    () => bossInbox.filter((i) => i.status !== 'done').length,
    [bossInbox],
  );

  const headerInboxBadgeCount = useMemo(() => {
    const alertBadge = unreadAlertCount > 0 ? unreadAlertCount : lowOrOutStockCount > 0 ? 1 : 0;
    if (permissions.canViewBossInbox) {
      return openBossInboxCount + alertBadge;
    }
    return alertBadge;
  }, [permissions.canViewBossInbox, unreadAlertCount, openBossInboxCount, lowOrOutStockCount]);

  useEffect(() => {
    if (
      !useCloud ||
      alertsMutedState ||
      pendingQueueCount <= 0 ||
      isDesktopViewport() ||
      (!permissions.canCocinero && !permissions.canBartender) ||
      permissions.isAdmin
    ) {
      return;
    }
    const id = window.setInterval(() => {
      playAlertSound('order', { desktop: false });
      vibrateAlert('order');
    }, 35_000);
    return () => window.clearInterval(id);
  }, [
    useCloud,
    alertsMutedState,
    pendingQueueCount,
    permissions.canCocinero,
    permissions.canBartender,
    permissions.isAdmin,
  ]);

  const defaultInboxArea: InboxArea = useMemo(() => {
    if (permissions.canCocinero && !permissions.canBartender && !permissions.canMesero) return 'cocina';
    if (permissions.canBartender && !permissions.canMesero) return 'barra';
    if (permissions.canCajaFull && !permissions.canMesero) return 'caja';
    return 'salon';
  }, [permissions]);

  const activeTab = useMemo(
    () => (selectedTabId ? (openTabs.find((t) => t.id === selectedTabId) ?? null) : null),
    [openTabs, selectedTabId],
  );
  const hasDraftTray =
    resolvedNav === 'comanda' && Boolean(activeTab?.draftItems && activeTab.draftItems.length > 0);
  const hasStickyCheckoutBar =
    resolvedNav === 'comanda' &&
    !hasDraftTray &&
    Boolean(activeTab && activeTab.items.length > 0);

  const [clockNow, setClockNow] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setClockNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const currentShiftDayKey = useMemo(
    () => getBusinessDayKey(new Date(clockNow), settings.shiftCutoffHour),
    [clockNow, settings.shiftCutoffHour],
  );

  const canEditBcv = permissions.isAdmin || permissions.canCajaFull;

  const toggleableProducts = useMemo(() => {
    if (
      permissions.isAdmin ||
      permissions.canCajaFull ||
      (permissions.canManageKitchenStock && permissions.canManageBarStock)
    ) {
      return products;
    }
    if (permissions.canManageKitchenStock) {
      return products.filter((p) => p.station === 'cocina');
    }
    if (permissions.canManageBarStock) {
      return products.filter((p) => p.station !== 'cocina');
    }
    return [];
  }, [permissions, products]);

  const offProductsCount = useMemo(
    () => toggleableProducts.filter((p) => p.available === false).length,
    [toggleableProducts],
  );

  // --- Settings & BCV Rate ---
  const handleSaveBcvRate = (newRate: number) => {
    const now = new Date().toISOString();
    const safeRate = round2(newRate);
    const nextSettings: AppSettings = {
      ...settings,
      bcvRate: safeRate,
      bcvUpdatedAt: now,
    };
    if (useCloud) {
      void updateBcvRateDoc(safeRate, now).catch(() => {
        showToast('No se pudo actualizar la tasa BCV.', 'danger');
      });
    } else {
      setLocalState((prev) => ({ ...prev, updatedAt: now, settings: nextSettings }));
    }
    showToast(`Tasa BCV actualizada a ${formatRate(newRate)} Bs/$`, 'success');
  };

  const handleUpdateSettings = (partial: Partial<AppSettings>, toastMessage?: string) => {
    if (useCloud && !permissions.isAdmin) return;
    const now = new Date().toISOString();
    const nextSettings: AppSettings = {
      ...settings,
      ...partial,
    };
    if (useCloud) {
      void saveSettingsDoc(nextSettings)
        .then(() => {
          if (toastMessage) showToast(toastMessage, 'success');
        })
        .catch(() => showToast('No se pudieron guardar los ajustes.', 'danger'));
    } else {
      setLocalState((prev) => ({ ...prev, updatedAt: now, settings: nextSettings }));
      if (toastMessage) {
        showToast(toastMessage, 'success');
      }
    }
  };

  const handleUpdateTodayCashFund = async (
    dayKey: string,
    fund: ShiftCashFund,
  ): Promise<boolean> => {
    const safeFund: ShiftCashFund = {
      ...fund,
      usd: round2(Math.max(0, fund.usd)),
      bs: round2(Math.max(0, fund.bs)),
    };
    if (useCloud) {
      try {
        await saveCashFundDoc(dayKey, safeFund);
        return true;
      } catch (err: unknown) {
        console.error('[Comanda] saveCashFundDoc:', err);
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code: unknown }).code)
            : '';
        showToast(
          code
            ? `No se pudo guardar el fondo de caja (${code}).`
            : 'No se pudo guardar el fondo de caja.',
          'danger',
        );
        return false;
      }
    }
    const now = new Date().toISOString();
    setLocalState((prev) => ({
      ...prev,
      updatedAt: now,
      cashFundsByDay: {
        ...prev.cashFundsByDay,
        [dayKey]: safeFund,
      },
    }));
    return true;
  };

  const {
    handleSelectTab,
    handleCreateTab,
    handleRenameTab,
    handleUpdateTabService,
    handleDeleteTab,
    handleAddProductToDraft,
    handleAddModifiedProductToDraft,
    handleAddProductDirect,
    handleAddModifiedProductDirect,
    handleUpdateTabLineModifiers,
    handleQuickDecrementProduct,
    handleOpenTabInComanda,
    handleCreateTabAndOpen,
    handleUpdateDraftQty,
    handleDiscardDraft,
    handleRepeatLastRound,
    handleCommitDraftRound,
    handleSetConfirmedItemQty,
    handleAddToboToTab,
    handleDeliverToboRoundOnTab,
    handleSplitTabItems,
    handleUpdateItemPrepStatus,
    handleCancelPendingItem,
    handleReportItemWaste,
  } = useTabActions({
    useCloud,
    permissions,
    actorUid,
    actorName,
    settings,
    products,
    stockItems,
    openTabs,
    selectedTabId,
    localState,
    setLocalState,
    setLocalStockItems,
    setLocalWasteLogs,
    setLocalStationAlerts,
    setSelectedTabId,
    setActiveNav,
    showToast,
  });

  const {
    handleFetchReceipt,
    handleCloseTabPaid,
    handleCloseTabAsDebt,
    handleCloseTabAsInternalCourtesy,
    handlePartialPayTab,
    handleQuickDetailedSale,
    handleToggleJuridicoCheck,
    handleSettleDebt,
    handleVoidDebt,
    handleUpdateClosedTabPayments,
  } = useCheckoutActions({
    useCloud,
    permissions,
    actorUid,
    actorName,
    settings,
    products,
    stockItems,
    openTabs,
    closedTabs,
    localState,
    localReceipts,
    setLocalState,
    setLocalStockItems,
    setLocalReceipts,
    setLocalJuridicoChecks,
    setLocalPendingTobos,
    setSelectedTabId,
    showToast,
  });

  const {
    handleAddProduct,
    handleUpdateProduct,
    handleUpdateProductOptionGroups,
    handleUpdatePublicMenuBatch,
    handleDeleteProduct,
    handleAdjustStock,
    handleSetStock,
    handleToggleProductAvailable,
    handleActivateAllProducts,
    handleSaveStockItem,
    handleDeleteStockItem,
    handleLogWaste,
    handleLogInternalConsumption,
    handleSendBossRequest,
    handleUpdateBossInboxStatus,
    handleSyncV2CatalogAndStarterStock,
  } = useInventoryActions({
    useCloud,
    actorUid,
    actorName,
    shiftCutoffHour: settings.shiftCutoffHour,
    products,
    openTabs,
    stockItems,
    setLocalState,
    setLocalStockItems,
    setLocalWasteLogs,
    setLocalInternalConsumption,
    setLocalBossInbox,
    showToast,
  });

  const {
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
  } = useAdminActions({
    useCloud,
    permissions,
    actorName,
    settings,
    openTabs,
    cashFundsByDay,
    teamUsers: cloud.teamUsers,
    effectiveStateForAjustes,
    setLocalState,
    setActiveNav,
    setRolePreview,
    setAdminPinUnlockedUid,
    handleUpdateSettings,
    handleSignOut,
    showToast,
  });

  const handleSignOutWithDeviceSync = () => {
    if (currentIsCajaCapable !== null) {
      setIsCajaDevice(currentIsCajaCapable);
    }
    handleSignOutClean();
  };

  const handleDeliverPendingToboRound = (toboId: string, beers: ToboRoundBeer[]) => {
    const target = pendingTobos.find((t) => t.id === toboId);
    if (!target) return;
    const nowIso = new Date().toISOString();
    const applied = applyToboDeliveryRound({
      currentDelivered: target.deliveredUnits,
      totalUnits: target.totalUnits,
      allowedBeerIds: target.allowedBeerIds,
      beers,
      byName: actorName,
      atIso: nowIso,
    });
    if (!applied.ok || !applied.round) {
      showToast(applied.error ?? 'Tanda inválida.', 'danger');
      return;
    }
    const updated: PendingToboRecord = {
      ...target,
      deliveredUnits: applied.nextDelivered,
      rounds: [...target.rounds, applied.round],
      status: applied.nextDelivered >= target.totalUnits ? 'completed' : 'pending',
      updatedAt: nowIso,
    };
    const beerTx = applied.beerDeductions.map((d) => ({
      productId: d.productId,
      delta: -d.qty,
    }));

    if (useCloud) {
      void savePendingToboDoc(updated).catch(() => {
        showToast('No se pudo actualizar el tobo pendiente.', 'danger');
      });
      if (beerTx.length > 0) {
        void adjustProductsStockTx(beerTx).catch(() => undefined);
      }
    } else {
      setLocalPendingTobos((prev) => prev.map((p) => (p.id === toboId ? updated : p)));
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        products: prev.products.map((p) => {
          const hit = beerTx.find((tx) => tx.productId === p.id);
          return hit ? { ...p, stock: Math.max(0, round2(p.stock + hit.delta)) } : p;
        }),
      }));
    }
    showToast(
      updated.status === 'completed'
        ? `Tobo ${target.tabName} completado (${updated.deliveredUnits}/${updated.totalUnits}).`
        : `Tanda entregada (${updated.deliveredUnits}/${updated.totalUnits}).`,
      updated.status === 'completed' ? 'success' : 'neutral',
    );
  };

  // --- Auth Gate (blocks unauthenticated / pending / off-shift / revoked users before rendering any business data) ---
  if (!localFallbackMode) {
    if (authLoading || (firebaseUser && profileLoading)) {
      return (
        <AuthGateView
          mode="loading"
          onSignInGoogle={handleSignInGoogle}
          onSignOut={handleSignOutWithDeviceSync}
          onContinueLocal={allowEmergencyLocal ? () => setLocalFallbackMode(true) : undefined}
        />
      );
    }

    if (!firebaseUser) {
      return (
        <AuthGateView
          mode="signed_out"
          error={authError}
          busy={authBusy}
          onSignInGoogle={handleSignInGoogle}
          onSignOut={handleSignOutWithDeviceSync}
          onContinueLocal={allowEmergencyLocal ? () => setLocalFallbackMode(true) : undefined}
        />
      );
    }

    if (!userProfile && authError) {
      return (
        <AuthGateView
          mode="profile_error"
          email={firebaseUser.email}
          error={authError}
          onSignInGoogle={handleSignInGoogle}
          onSignOut={handleSignOutWithDeviceSync}
          onRetryProfile={retryProfile}
          onContinueLocal={allowEmergencyLocal ? () => setLocalFallbackMode(true) : undefined}
        />
      );
    }

    if (!userProfile || userProfile.status === 'pending') {
      return (
        <AuthGateView
          mode="pending"
          profile={userProfile}
          email={firebaseUser.email}
          onSignInGoogle={handleSignInGoogle}
          onSignOut={handleSignOutWithDeviceSync}
          onContinueLocal={allowEmergencyLocal ? () => setLocalFallbackMode(true) : undefined}
        />
      );
    }

    if (userProfile.status === 'revoked') {
      return (
        <AuthGateView
          mode="revoked"
          profile={userProfile}
          email={firebaseUser.email}
          onSignInGoogle={handleSignInGoogle}
          onSignOut={handleSignOutWithDeviceSync}
          onContinueLocal={allowEmergencyLocal ? () => setLocalFallbackMode(true) : undefined}
        />
      );
    }

    if (!userProfile.onShift && !userProfile.isOwner && !userProfile.isAdmin) {
      return (
        <AuthGateView
          mode="off_shift"
          profile={userProfile}
          email={firebaseUser.email}
          onSignInGoogle={handleSignInGoogle}
          onSignOut={handleSignOutWithDeviceSync}
          onContinueLocal={allowEmergencyLocal ? () => setLocalFallbackMode(true) : undefined}
        />
      );
    }
  }

  const currentPreviewLabel =
    ROLE_PREVIEW_OPTIONS.find((o) => o.id === rolePreview)?.label ?? 'Todos';

  const authAccountSection = (
    <section className="card form-stack" aria-label="Cuenta y sesión">
      <div className="section-header">
        <h3 className="section-title" style={{ fontSize: '0.96rem' }}>
          {useCloud ? 'Sesión activa' : 'Modo solo en este teléfono'}
        </h3>
        {useCloud && userProfile && (
          <span className="status-pill ok">
            {userProfile.isOwner ? 'Jefe' : userProfile.isAdmin ? 'Admin' : 'En turno'}
          </span>
        )}
      </div>

      {useCloud && userProfile ? (
        <>
          <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            <strong>{userProfile.displayName}</strong>
            {firebaseUser?.email ? ` · ${firebaseUser.email}` : ''}
          </div>
          {requiresAdminPin && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => {
                if (adminUnlocked) {
                  setAdminPinUnlockedUid(null);
                  showToast('Modo Admin bloqueado.', 'neutral');
                } else {
                  setAdminPinInput('');
                  setAdminPinError('');
                  setAdminPinSheetOpen(true);
                }
              }}
            >
              {adminUnlocked ? 'Bloquear modo Admin' : 'Desbloquear modo Admin con PIN'}
            </button>
          )}
          <button
            type="button"
            id="btn-ajustes-signout"
            className="btn btn-sm btn-ghost"
            onClick={handleSignOutWithDeviceSync}
          >
            Cerrar sesión
          </button>
        </>
      ) : (
        <div className="form-stack" style={{ gap: 8 }}>
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            Los datos se guardan solo en este dispositivo sin sincronizar con el equipo.
          </div>
          <button
            type="button"
            id="btn-connect-team"
            className="btn btn-sm btn-primary"
            onClick={() => {
              setLocalFallbackMode(false);
              setRolePreview('actual');
            }}
          >
            Iniciar sesión con el equipo
          </button>
        </div>
      )}
    </section>
  );

  const teamSection =
    useCloud && permissions.canManageTeam && userProfile ? (
      <Suspense fallback={null}>
        <TeamManageSection
          currentUser={userProfile}
          users={cloud.teamUsers}
          emailsByUid={cloud.teamEmailsByUid}
          adminPin={activeAdminPin}
          onUpdateUser={handleUpdateTeamUser}
          onTurnOffAllShift={() => {
            void handleTurnOffAllStaffShift();
          }}
          onSaveAdminPin={handleSaveAdminPin}
        />
      </Suspense>
    ) : undefined;

  return (
    <div
      className={`app-shell ${sidebarCompact ? 'sidebar-compact' : ''} ${permissions.canCharge && detailedSheetOpen ? 'has-detailed-drawer' : ''}`}
    >
      {/* Fixed Top Header */}
      <header className="app-header">
        <div className="brand-block">
          <div className="brand-mark">
            <BrandLogo size={26} />
          </div>
          <div className="brand-text">
            <h1 className="brand-title">
              {settings.businessName && settings.businessName !== 'Comanda Local'
                ? settings.businessName
                : 'PLAY · CAFÉ'}
            </h1>
          </div>
        </div>

        <div className="header-actions-row">
          {canUseRolePreview && (
            <button
              type="button"
              id="btn-role-preview"
              className={`role-preview-chip ${rolePreview !== 'actual' ? 'active' : ''}`}
              onClick={() => setRolePreviewOpen(true)}
              aria-label="Cambiar vista de rol"
            >
              {rolePreview === 'actual' ? 'Vista' : currentPreviewLabel}
            </button>
          )}

          {requiresAdminPin && !adminUnlocked && (
            <button
              type="button"
              id="btn-unlock-pin"
              className="role-preview-chip"
              onClick={() => {
                setAdminPinInput('');
                setAdminPinError('');
                setAdminPinSheetOpen(true);
              }}
            >
              PIN
            </button>
          )}

          {(permissions.canMesero ||
            permissions.canCharge ||
            permissions.canCajaFull ||
            permissions.isAdmin) && (
            <button
              type="button"
              id="btn-header-qr-menu"
              className="role-preview-chip"
              onClick={() => setQrMenuOpen(true)}
              aria-label="Mostrar QR del menú"
            >
              QR
            </button>
          )}

          <button
            type="button"
            id="btn-boss-inbox"
            className="header-icon-btn"
            onClick={() => {
              setUnreadAlertCount(0);
              setInboxSheetOpen(true);
            }}
            aria-label="Alertas y avisos"
          >
            <IconBell size={18} />
            {headerInboxBadgeCount > 0 && (
              <span className="header-icon-badge tabular">{headerInboxBadgeCount}</span>
            )}
          </button>

          <button
            type="button"
            id="header-bcv-badge"
            className="bcv-badge"
            onClick={() => {
              if (canEditBcv) {
                setBcvSheetOpen(true);
              } else {
                showToast(`Tasa BCV actual: Bs ${formatRate(settings.bcvRate)}`, 'neutral');
              }
            }}
            aria-label={`Tasa BCV: Bs ${formatRate(settings.bcvRate)}`}
          >
            <span className="bcv-badge-label">BCV</span>
            <span className="bcv-badge-value tabular">Bs {formatRate(settings.bcvRate)}</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`app-main ${hasDraftTray ? 'has-draft-tray' : hasStickyCheckoutBar ? 'has-checkout-bar' : ''}`}
      >
        {applyUpdateFn && (
          <div className="update-banner" id="app-update-banner" role="status">
            <span>Nueva versión disponible</span>
            <div style={{ display: 'inline-flex', gap: 6 }}>
              <button
                type="button"
                id="btn-apply-update"
                className="btn btn-xs btn-primary"
                onClick={() => applyUpdateFn()}
              >
                Actualizar
              </button>
              <button
                type="button"
                className="btn btn-xs btn-ghost"
                onClick={() => setApplyUpdateFn(null)}
                aria-label="Cerrar aviso"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {resolvedNav === 'mesas' && (
          <MesasView
            businessName={settings.businessName}
            currentShiftDayKey={currentShiftDayKey}
            products={products}
            stockItems={stockItems}
            pendingTobos={pendingTobos}
            openTabs={openTabs}
            closedTabs={closedTabs}
            bcvRate={settings.bcvRate}
            paymentChannels={settings.paymentChannels}
            canCharge={permissions.canCharge}
            onDeliverPendingToboRound={handleDeliverPendingToboRound}
            amountVisibility={amountVisibility}
            onChangeAmountVisibility={setAmountVisibility}
            onOpenTabInComanda={handleOpenTabInComanda}
            onCreateTabAndOpen={handleCreateTabAndOpen}
            onOpenDetailedSale={() => setDetailedSheetOpen(true)}
            onNotify={showToast}
            onSettleDebt={handleSettleDebt}
            canVoidDebt={permissions.isAdmin}
            onVoidDebt={handleVoidDebt}
            canEditClosedPayment={permissions.isAdmin}
            onUpdateClosedTabPayments={handleUpdateClosedTabPayments}
            statusFilter={mesasFilter}
            onChangeStatusFilter={handleChangeMesasFilter}
          />
        )}

        <Suspense
          fallback={
            <div className="view-section" aria-busy="true">
              Cargando…
            </div>
          }
        >
          {resolvedNav === 'comanda' && (
            <ComandaView
              businessName={settings.businessName}
              products={products}
              stockItems={stockItems}
              openTabs={openTabs}
              activeTabId={activeTab?.id ?? null}
              bcvRate={settings.bcvRate}
              paymentChannels={settings.paymentChannels}
              canCharge={permissions.canCharge}
              isPureWaiter={isPureWaiter(permissions)}
              canToggleProducts={permissions.canToggleProducts}
              offProductsCount={offProductsCount}
              onOpenAvailability={() => setAvailabilitySheetOpen(true)}
              defaultDeliveryFeeUsd={settings.defaultDeliveryFeeUsd ?? 2}
              onGoToMesas={() => setActiveNav('mesas')}
              onOpenDetailedSale={() => setDetailedSheetOpen(true)}
              onNotify={showToast}
              onSelectTab={handleSelectTab}
              onCreateTab={handleCreateTab}
              onRenameTab={handleRenameTab}
              onDeleteTab={handleDeleteTab}
              onAddProductToDraft={handleAddProductToDraft}
              onAddModifiedProductToDraft={handleAddModifiedProductToDraft}
              onAddProductDirect={handleAddProductDirect}
              onAddModifiedProductDirect={handleAddModifiedProductDirect}
              onUpdateLineModifiers={handleUpdateTabLineModifiers}
              onQuickDecrementProduct={handleQuickDecrementProduct}
              onUpdateTabService={handleUpdateTabService}
              onUpdateDraftQty={handleUpdateDraftQty}
              onDiscardDraft={handleDiscardDraft}
              onRepeatLastRound={handleRepeatLastRound}
              onCommitDraftRound={handleCommitDraftRound}
              onSetConfirmedItemQty={handleSetConfirmedItemQty}
              onReportItemWaste={handleReportItemWaste}
              onAddToboToTab={handleAddToboToTab}
              onDeliverToboRoundOnTab={handleDeliverToboRoundOnTab}
              onSplitTabItems={handleSplitTabItems}
              onCloseTabPaid={handleCloseTabPaid}
              onCloseTabAsDebt={handleCloseTabAsDebt}
              allowInternalCourtesy={permissions.canCajaFull || permissions.isAdmin}
              onCloseTabAsInternalCourtesy={handleCloseTabAsInternalCourtesy}
              onPartialPayTab={handlePartialPayTab}
            />
          )}

          {resolvedNav === 'colas' && (
            <StationQueueView
              openTabs={openTabs}
              pendingTobos={pendingTobos}
              products={products}
              stockItems={stockItems}
              canCocina={permissions.canCocinero}
              canBarra={permissions.canBartender}
              alertsMuted={alertsMutedState}
              onToggleMute={handleToggleAlertsMute}
              onUpdateItemStatus={handleUpdateItemPrepStatus}
              onCancelPendingItem={handleCancelPendingItem}
              onReportItemWaste={handleReportItemWaste}
              onDeliverPendingToboRound={handleDeliverPendingToboRound}
              onDeliverOpenToboRound={handleDeliverToboRoundOnTab}
            />
          )}

          {resolvedNav === 'inventario' && (
            <StockHubView
              permissions={permissions}
              products={products}
              stockItems={stockItems}
              bcvRate={settings.bcvRate}
              hasPendingV2Upgrade={hasPendingV2Upgrade}
              onSyncV2Catalog={
                permissions.isAdmin ? handleSyncV2CatalogAndStarterStock : undefined
              }
              onOpenMenuCurator={
                permissions.isAdmin ? () => setPublicMenuCuratorOpen(true) : undefined
              }
              onAddProduct={handleAddProduct}
              onUpdateProduct={handleUpdateProduct}
              onUpdateProductOptions={handleUpdateProductOptionGroups}
              onDeleteProduct={handleDeleteProduct}
              onAdjustStock={handleAdjustStock}
              onSetStock={handleSetStock}
              onToggleProductAvailable={handleToggleProductAvailable}
              onSaveStockItem={handleSaveStockItem}
              onDeleteStockItem={handleDeleteStockItem}
              onLogWaste={handleLogWaste}
              onLogInternalConsumption={handleLogInternalConsumption}
            />
          )}

          {resolvedNav === 'caja' && (
            <CajaView
              businessName={settings.businessName}
              currentBcvRate={settings.bcvRate}
              currentShiftDayKey={currentShiftDayKey}
              closedTabs={closedTabs}
              paymentChannels={settings.paymentChannels}
              cashFundsByDay={cashFundsByDay}
              defaultCashFund={settings.defaultCashFund}
              juridicoChecks={juridicoChecks}
              onToggleJuridicoCheck={handleToggleJuridicoCheck}
              wasteLogs={wasteLogs}
              internalConsumption={internalConsumption}
              canTurnOffStaff={useCloud && permissions.canManageTeam}
              activeOperationalStaffCount={activeOperationalStaffCount}
              onTurnOffAllStaff={
                useCloud && permissions.canManageTeam
                  ? () => {
                      void handleTurnOffAllStaffShift();
                    }
                  : undefined
              }
              canCloseShift={permissions.isAdmin}
              canClearCaja={permissions.isAdmin}
              canToggleProducts={permissions.canToggleProducts}
              offProductsCount={offProductsCount}
              amountVisibility={amountVisibility}
              onChangeAmountVisibility={setAmountVisibility}
              onOpenAvailability={() => setAvailabilitySheetOpen(true)}
              onOpenDetailedSale={
                permissions.canCharge ? () => setDetailedSheetOpen((v) => !v) : undefined
              }
              onFetchReceipt={handleFetchReceipt}
              onLoadAllHistory={useCloud ? loadAllClosedTabs : undefined}
              onCloseShift={(dayKey, turnOffStaff) => {
                void handleCloseShift(dayKey, turnOffStaff);
              }}
              onUpdateTodayCashFund={handleUpdateTodayCashFund}
              onSettleDebt={handleSettleDebt}
              canVoidDebt={permissions.isAdmin}
              onVoidDebt={handleVoidDebt}
              canEditClosedPayment={permissions.isAdmin}
              onUpdateClosedTabPayments={handleUpdateClosedTabPayments}
              onExportBackup={handleExportBackup}
              onNotify={showToast}
              onClearToday={handleClearToday}
              onClearAllHistory={handleClearAllHistory}
            />
          )}

          {resolvedNav === 'ajustes' && (
            <AjustesView
              state={effectiveStateForAjustes}
              canInstallPwa={Boolean(installPrompt)}
              onInstallPwa={handleInstallPwa}
              onUpdateSettings={handleUpdateSettings}
              onExportBackup={handleExportBackup}
              onImportState={handleImportState}
              onLoadMenuOnly={handleLoadMenuOnly}
              onResetDemo={handleResetDemo}
              onFactoryReset={handleFactoryReset}
              teamSection={teamSection}
              authSection={authAccountSection}
              sidebarCompact={sidebarCompact}
              onChangeSidebarCompact={(compact) => handleSetSidebarCompact(compact, true)}
              privacyAutoHideMinutes={privacyAutoHideMinutes}
              onChangePrivacyAutoHideMinutes={handleChangePrivacyAutoHideMinutes}
              onOpenQrMenu={() => setQrMenuOpen(true)}
              onSyncV2Catalog={
                permissions.isAdmin ? handleSyncV2CatalogAndStarterStock : undefined
              }
              hasPendingV2Upgrade={hasPendingV2Upgrade}
            />
          )}
        </Suspense>
      </main>

      {/* Role-Adaptive Navigation Bar */}
      <nav
        className={`bottom-nav nav-cols-${allowedNavs.length}`}
        aria-label="Navegación principal"
      >
        <div className="sidebar-brand-row">
          <span className="sidebar-brand-label">PLAY · CAFÉ</span>
          <button
            type="button"
            id="btn-toggle-sidebar"
            className="sidebar-toggle-btn"
            onClick={() => handleSetSidebarCompact(!sidebarCompact)}
            aria-label={
              sidebarCompact
                ? 'Mostrar nombres en la barra lateral'
                : 'Ocultar nombres y dejar solo íconos'
            }
            aria-pressed={sidebarCompact}
            title={sidebarCompact ? 'Mostrar nombres' : 'Solo íconos'}
          >
            {sidebarCompact ? <IconPanelLeftOpen size={17} /> : <IconPanelLeftClose size={17} />}
          </button>
        </div>

        {allowedNavs.includes('mesas') && (
          <button
            type="button"
            id="nav-mesas"
            className={`nav-item ${resolvedNav === 'mesas' ? 'active' : ''}`}
            onClick={() => setActiveNav('mesas')}
            aria-current={resolvedNav === 'mesas' ? 'page' : undefined}
            aria-label="Mesas"
            title="Mesas"
          >
            <IconGrid size={20} />
            <span className="nav-label">Mesas</span>
            {openTabs.length > 0 && (
              <span
                className="nav-badge warn tabular"
                aria-label={`${openTabs.length} cuentas abiertas`}
              >
                {openTabs.length}
              </span>
            )}
          </button>
        )}

        {allowedNavs.includes('comanda') && (
          <button
            type="button"
            id="nav-comanda"
            className={`nav-item ${resolvedNav === 'comanda' ? 'active' : ''}`}
            onClick={() => setActiveNav('comanda')}
            aria-current={resolvedNav === 'comanda' ? 'page' : undefined}
            aria-label="Comanda"
            title="Comanda"
          >
            <IconClipboard size={20} />
            <span className="nav-label">Comanda</span>
          </button>
        )}

        {allowedNavs.includes('colas') && (
          <button
            type="button"
            id="nav-colas"
            className={`nav-item ${resolvedNav === 'colas' ? 'active' : ''}`}
            onClick={() => setActiveNav('colas')}
            aria-current={resolvedNav === 'colas' ? 'page' : undefined}
            aria-label="Colas"
            title="Colas"
          >
            <IconQueue size={20} />
            <span className="nav-label">Colas</span>
            {pendingQueueCount > 0 && (
              <span
                className="nav-badge tabular"
                aria-label={`${pendingQueueCount} pedidos pendientes`}
              >
                {pendingQueueCount}
              </span>
            )}
          </button>
        )}

        {allowedNavs.includes('inventario') && (
          <button
            type="button"
            id="nav-inventario"
            className={`nav-item ${resolvedNav === 'inventario' ? 'active' : ''}`}
            onClick={() => setActiveNav('inventario')}
            aria-current={resolvedNav === 'inventario' ? 'page' : undefined}
            aria-label="Stock"
            title="Stock"
          >
            <IconBox size={20} />
            <span className="nav-label">Stock</span>
            {lowOrOutStockCount > 0 && (
              <span
                className={`nav-badge tabular ${outStockCount === 0 ? 'warn' : ''}`}
                aria-label={`${lowOrOutStockCount} productos con stock bajo o agotado`}
              >
                {lowOrOutStockCount}
              </span>
            )}
          </button>
        )}

        {allowedNavs.includes('caja') && (
          <button
            type="button"
            id="nav-caja"
            className={`nav-item ${resolvedNav === 'caja' ? 'active' : ''}`}
            onClick={() => setActiveNav('caja')}
            aria-current={resolvedNav === 'caja' ? 'page' : undefined}
            aria-label="Caja"
            title="Caja"
          >
            <IconCash size={20} />
            <span className="nav-label">Caja</span>
            {openDebtCount > 0 && (
              <span
                className="nav-badge warn tabular"
                aria-label={`${openDebtCount} deudas pendientes`}
              >
                {openDebtCount}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          id="nav-ajustes"
          className={`nav-item ${resolvedNav === 'ajustes' ? 'active' : ''}`}
          onClick={() => setActiveNav('ajustes')}
          aria-current={resolvedNav === 'ajustes' ? 'page' : undefined}
          aria-label="Ajustes"
          title="Ajustes"
        >
          <IconSettings size={20} />
          <span className="nav-label">Ajustes</span>
        </button>
      </nav>

      {/* Quick BCV Rate Sheet */}
      <BcvRateSheet
        open={bcvSheetOpen}
        currentRate={settings.bcvRate}
        updatedAt={settings.bcvUpdatedAt}
        onClose={() => setBcvSheetOpen(false)}
        onSaveRate={handleSaveBcvRate}
      />

      {/* Quick Detailed Sale Lateral Drawer ("Detallado" — non-blocking) */}
      {permissions.canCharge && (
        <DetailedSaleSheet
          open={detailedSheetOpen}
          products={products}
          bcvRate={settings.bcvRate}
          paymentChannels={settings.paymentChannels}
          onOpen={() => setDetailedSheetOpen(true)}
          onClose={() => setDetailedSheetOpen(false)}
          onConfirmDetailedSale={handleQuickDetailedSale}
        />
      )}

      {/* Boss Inbox / Team Request Sheet */}
      <BossInboxSheet
        open={inboxSheetOpen}
        canViewBossInbox={permissions.canViewBossInbox}
        alertsMuted={alertsMutedState}
        recentAlerts={recentAlerts}
        notifPermission={notifPermission}
        wakeLockEnabled={wakeLockEnabled}
        wakeLockSupported={supportsWakeLock()}
        inboxItems={bossInbox}
        products={products}
        stockItems={stockItems}
        defaultArea={defaultInboxArea}
        onClose={() => setInboxSheetOpen(false)}
        onToggleMute={handleToggleAlertsMute}
        onEnableNotifications={() => {
          void handleEnableNotifications();
        }}
        onTestAlert={handleTestAlert}
        onToggleWakeLock={handleToggleWakeLock}
        onSendRequest={handleSendBossRequest}
        onUpdateStatus={handleUpdateBossInboxStatus}
      />

      {/* Fast Product Availability ON/OFF Sheet (Caja, Comanda, Cocina, Barra) */}
      <QrMenuModal
        open={qrMenuOpen}
        businessName={settings.businessName}
        onClose={() => setQrMenuOpen(false)}
        onOpenCurator={
          permissions.isAdmin
            ? () => {
                setQrMenuOpen(false);
                setPublicMenuCuratorOpen(true);
              }
            : undefined
        }
        onNotify={showToast}
      />

      {permissions.isAdmin && (
        <PublicMenuCuratorSheet
          open={publicMenuCuratorOpen}
          products={products}
          onClose={() => setPublicMenuCuratorOpen(false)}
          onApplyPatches={handleUpdatePublicMenuBatch}
          onOpenQrModal={() => {
            setPublicMenuCuratorOpen(false);
            setQrMenuOpen(true);
          }}
        />
      )}

      {permissions.canToggleProducts && (
        <ProductAvailabilitySheet
          open={availabilitySheetOpen}
          products={toggleableProducts}
          onClose={() => setAvailabilitySheetOpen(false)}
          onToggleAvailable={handleToggleProductAvailable}
          onActivateAll={handleActivateAllProducts}
        />
      )}

      {/* Role Preview Switcher Sheet */}
      <BottomSheet
        open={rolePreviewOpen}
        title="Probar vista por rol"
        onClose={() => setRolePreviewOpen(false)}
        id="role-preview-sheet"
      >
        <div className="form-stack" style={{ gap: 8 }}>
          {ROLE_PREVIEW_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              id={`btn-preview-${opt.id}`}
              className={`channel-option-card ${rolePreview === opt.id ? 'selected' : ''}`}
              onClick={() => {
                setRolePreview(opt.id);
                setRolePreviewOpen(false);
              }}
              style={{ textAlign: 'left', justifyContent: 'space-between' }}
            >
              <div>
                <div style={{ fontWeight: 800, fontSize: '0.92rem' }}>{opt.label}</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: 2 }}>
                  {opt.desc}
                </div>
              </div>
              {rolePreview === opt.id && <span className="status-pill ok">Activa</span>}
            </button>
          ))}
        </div>
      </BottomSheet>

      {/* Admin PIN Unlock Sheet */}
      <BottomSheet
        open={adminPinSheetOpen}
        title="PIN de Admin"
        onClose={() => setAdminPinSheetOpen(false)}
        id="admin-pin-sheet"
      >
        <div className="form-stack">
          <div className="field">
            <label htmlFor="admin-pin-verify">Ingresa el PIN para activar permisos de Admin</label>
            <input
              id="admin-pin-verify"
              type="password"
              inputMode="numeric"
              maxLength={6}
              className="input tabular"
              value={adminPinInput}
              onChange={(e) => {
                setAdminPinInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                setAdminPinError('');
              }}
              placeholder="PIN de 4 a 6 dígitos"
              autoFocus
            />
          </div>
          {adminPinError && (
            <div style={{ color: 'var(--danger)', fontSize: '0.84rem', fontWeight: 700 }}>
              {adminPinError}
            </div>
          )}
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => {
              if (adminPinInput === activeAdminPin) {
                setAdminPinUnlockedUid(firebaseUser?.uid ?? null);
                setAdminPinSheetOpen(false);
                showToast('Permisos de Admin activados.', 'success');
              } else {
                setAdminPinError('PIN incorrecto.');
              }
            }}
          >
            Desbloquear Admin
          </button>
        </div>
      </BottomSheet>

      {/* Live Feedback Toast */}
      {toast && (
        <div
          className={`toast ${toast.tone} ${toast.undoAction ? 'has-undo' : ''} ${
            hasDraftTray ? 'with-draft-tray' : hasStickyCheckoutBar ? 'with-checkout' : ''
          }`}
          role="status"
          aria-live="polite"
          id="app-toast"
        >
          <span>{toast.message}</span>
          {toast.undoAction && (
            <button
              type="button"
              id="btn-toast-undo"
              className="toast-undo-btn"
              onClick={() => {
                const fn = toast.undoAction;
                setToast(null);
                fn?.();
              }}
            >
              Deshacer
            </button>
          )}
        </div>
      )}
    </div>
  );
}
