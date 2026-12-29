import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BcvRateSheet } from './components/BcvRateSheet';
import { BottomSheet } from './components/BottomSheet';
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
import type { ModifiedOrderSelection } from './components/ItemModifierSheet';
import type { PendingReceiptUpload } from './components/PaymentCollector';
import { ProductAvailabilitySheet } from './components/ProductAvailabilitySheet';
import {
  normalizeBalancedAllocations,
  updateClosedTabPayments,
  type JuridicoPaymentEntry,
} from './data/accounting.ts';
import { createDefaultMenuProducts } from './data/menuCatalog.ts';
import {
  createEmptyState,
  createSeedState,
  loadState,
  saveState,
  serializeBackup,
} from './data/storage.ts';
import {
  adjustProductStockTx,
  clearClosedTabsByDay,
  closeOpenTabAtomicDoc,
  decrementProductsStockTx,
  deleteOpenTabDoc,
  deleteProductDoc,
  deleteStockItemDoc,
  fetchPaymentReceiptDoc,
  incrementProductUsageDoc,
  partialPayOpenTabAtomicDoc,
  replaceAllMenuProducts,
  replaceCashFundsDocs,
  replaceCollectionDocs,
  saveAdminSecurityDoc,
  saveBossInboxItemDoc,
  saveCashFundDoc,
  saveClosedTabDoc,
  saveInternalConsumptionDoc,
  saveJuridicoCheckDoc,
  saveSettingsDoc,
  saveWasteLogDoc,
  setOperationalStaffOffShift,
  setProductAvailabilityDoc,
  setProductsAvailabilityBatch,
  settleClosedTabDebtDoc,
  updateBcvRateDoc,
  updateBossInboxStatusDoc,
  updateOpenTabItemsDoc,
  updateProductStockDoc,
  updateUserProfileDoc,
  upsertOpenTabDoc,
  upsertProductDoc,
  upsertStockItemDoc,
} from './firebase/db.ts';
import { useCloudSync } from './firebase/useCloudSync.ts';
import type {
  AppSettings,
  AppState,
  BossInboxItem,
  ClosedTab,
  InboxArea,
  InboxStatus,
  InternalConsumption,
  InternalConsumptionCategory,
  JuridicoCheck,
  NavTab,
  OpenTab,
  PaymentAllocation,
  PaymentChannelId,
  PaymentReceipt,
  PrepStatus,
  Product,
  RolePreviewMode,
  ShiftCashFund,
  StockItem,
  TabItem,
  TabServiceType,
  UserProfile,
  WasteLog,
} from './types.ts';
import { getEffectivePermissions } from './types.ts';
import { getBackNavigationController } from './utils/backNavigation.ts';
import {
  formatRate,
  formatUsd,
  generateId,
  getBusinessDayKey,
  getChannelLabel,
  getLocalDayKey,
  normalizeText,
  round2,
  usdToBs,
} from './utils/format.ts';
import { isAlertsMuted, setAlertsMuted } from './utils/sound.ts';
import type { AmountVisibilityMode } from './utils/privacy.ts';
import {
  buildPartialCheckoutPlan,
  buildTabItemNoteSummary,
  matchesTabItemKey,
  splitTabItemsByLineKey,
} from './utils/tabSplit.ts';
import { AuthGateView } from './views/AuthGateView';
import { BossInboxSheet } from './views/BossInboxSheet';
import { MesasView } from './views/MesasView';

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

function hasItemModifiers(item: TabItem): boolean {
  return Boolean(
    item.mixerLabel ||
      (item.removed && item.removed.length > 0) ||
      (item.extras && item.extras.length > 0) ||
      item.note,
  );
}

const buildItemNoteSummary = buildTabItemNoteSummary;

const matchesItemKey = matchesTabItemKey;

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

  const [selectedTabId, setSelectedTabId] = useState<string | null>(() => localState.activeTabId);
  const [activeNav, setActiveNav] = useState<NavTab>('mesas');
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
  const [alertsMutedState, setAlertsMutedState] = useState<boolean>(() => isAlertsMuted());
  const [sidebarCompact, setSidebarCompact] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COMPACT_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [amountVisibility, setAmountVisibility] = useState<AmountVisibilityMode>('hidden');
  const [toast, setToast] = useState<ToastState | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [applyUpdateFn, setApplyUpdateFn] = useState<(() => void) | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const activeNavRef = useRef<NavTab>('mesas');
  const navFromPopRef = useRef(false);
  const closingTabIdsRef = useRef<Set<string>>(new Set());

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

  const useCloud = isAuthorizedInCloud && !localFallbackMode;

  const settings = useMemo(
    () => (useCloud && cloud.settings ? cloud.settings : localState.settings),
    [useCloud, cloud.settings, localState.settings],
  );
  const products = useCloud ? cloud.products : localState.products;
  const openTabs = useCloud ? cloud.openTabs : localState.openTabs;
  const closedTabs = useCloud ? cloud.closedTabs : localState.closedTabs;
  const cashFundsByDay = useCloud ? cloud.cashFundsByDay : localState.cashFundsByDay;
  const juridicoChecks = useCloud ? cloud.juridicoChecks : localJuridicoChecks;
  const stockItems = useCloud ? cloud.stockItems : localStockItems;
  const wasteLogs = useCloud ? cloud.wasteLogs : localWasteLogs;
  const internalConsumption = useCloud ? cloud.internalConsumption : localInternalConsumption;
  const bossInbox = useCloud ? cloud.bossInbox : localBossInbox;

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
    if (!permissions.canViewBossInbox || alertsMutedState) return 0;
    return openBossInboxCount + (lowOrOutStockCount > 0 ? 1 : 0);
  }, [permissions.canViewBossInbox, alertsMutedState, openBossInboxCount, lowOrOutStockCount]);

  const defaultInboxArea: InboxArea = useMemo(() => {
    if (permissions.canCocinero && !permissions.canBartender && !permissions.canMesero) return 'cocina';
    if (permissions.canBartender && !permissions.canMesero) return 'barra';
    if (permissions.canCajaFull && !permissions.canMesero) return 'caja';
    return 'salon';
  }, [permissions]);

  const activeTab = useMemo(
    () => openTabs.find((t) => t.id === selectedTabId) ?? openTabs[0] ?? null,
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

  // --- Pure helper for linking Pago Móvil receipts to payments (committed atomically with tab write) ---
  const prepareReceipts = (
    payments: PaymentAllocation[],
    receiptUploads: PendingReceiptUpload[] | undefined,
    meta: { dayKey: string; tabName: string; nowIso: string },
  ): { linkedPayments: PaymentAllocation[]; receipts: PaymentReceipt[] } => {
    if (!receiptUploads || receiptUploads.length === 0) {
      return { linkedPayments: payments, receipts: [] };
    }
    const uploadByChannel = new Map<PaymentChannelId, PendingReceiptUpload>();
    for (const u of receiptUploads) {
      uploadByChannel.set(u.channelId, u);
    }
    const receipts: PaymentReceipt[] = [];
    const linkedPayments = payments.map((p) => {
      const upload = uploadByChannel.get(p.channelId);
      if (!upload) return p;
      const receiptId = generateId('rcpt');
      receipts.push({
        id: receiptId,
        dayKey: meta.dayKey,
        tabName: meta.tabName,
        channelId: p.channelId,
        channelLabel: p.labelSnapshot ?? getChannelLabel(p.channelId, settings.paymentChannels),
        amountBs: p.amountBs,
        amountUsd: p.amountUsd,
        reference: upload.reference || p.reference,
        dataUrl: upload.dataUrl,
        uploadedByUid: actorUid,
        uploadedByName: actorName,
        createdAt: meta.nowIso,
      });
      return {
        ...p,
        receiptId,
        reference: upload.reference || p.reference,
      };
    });
    return { linkedPayments, receipts };
  };

  const handleFetchReceipt = async (receiptId: string): Promise<PaymentReceipt | null> => {
    if (useCloud) {
      return fetchPaymentReceiptDoc(receiptId);
    }
    return localReceipts[receiptId] ?? null;
  };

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

  // --- Tabs / Comandas ---
  const handleSelectTab = (tabId: string) => {
    setSelectedTabId(tabId);
    if (!useCloud) {
      setLocalState((prev) => ({ ...prev, activeTabId: tabId }));
    }
  };

  const handleCreateTab = (name: string) => {
    const now = new Date().toISOString();
    const normalized = normalizeText(name);
    const isDetallado = normalized.startsWith('detallado');
    const serviceType: TabServiceType = normalized.includes('llevar')
      ? 'llevar'
      : normalized.includes('delivery')
        ? 'delivery'
        : 'local';
    const newTab: OpenTab = {
      id: generateId('tab'),
      nombre: name,
      ...(isDetallado ? { kind: 'detallado' as const } : {}),
      serviceType,
      ...(serviceType === 'delivery'
        ? { deliveryFeeUsd: settings.defaultDeliveryFeeUsd ?? 2 }
        : {}),
      createdByUid: actorUid,
      createdByName: actorName,
      createdAt: now,
      updatedAt: now,
      items: [],
    };
    setSelectedTabId(newTab.id);
    if (useCloud) {
      void upsertOpenTabDoc(newTab).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: [...prev.openTabs, newTab],
        activeTabId: newTab.id,
      }));
    }
    showToast(`Cuenta "${name}" creada.`, 'success');
  };

  const handleRenameTab = (tabId: string, newName: string) => {
    const now = new Date().toISOString();
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const updated: OpenTab = { ...target, nombre: newName, updatedAt: now };
    if (useCloud) {
      void upsertOpenTabDoc(updated).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
    }
    showToast(`Cuenta renombrada a "${newName}".`, 'success');
  };

  const handleUpdateTabService = (
    tabId: string,
    serviceType: TabServiceType,
    deliveryFeeUsd?: number,
  ) => {
    const now = new Date().toISOString();
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const updated: OpenTab = {
      ...target,
      serviceType,
      deliveryFeeUsd:
        serviceType === 'delivery'
          ? round2(Math.max(0, deliveryFeeUsd ?? settings.defaultDeliveryFeeUsd ?? 2))
          : 0,
      updatedAt: now,
    };
    if (useCloud) {
      void upsertOpenTabDoc(updated).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
    }
  };

  const handleDeleteTab = (tabId: string) => {
    const deleted = openTabs.find((t) => t.id === tabId);
    if (!deleted) return;
    const remaining = openTabs.filter((t) => t.id !== tabId);
    const nextActive = selectedTabId === tabId ? (remaining[0]?.id ?? null) : selectedTabId;
    setSelectedTabId(nextActive);

    if (useCloud) {
      void deleteOpenTabDoc(tabId).catch(() => {
        showToast('No se pudo cancelar la cuenta.', 'danger');
      });
      showToast('Cuenta cancelada.', 'neutral', () => {
        const restoredTab: OpenTab = {
          ...deleted,
          createdByUid: actorUid,
          createdByName: actorName,
          updatedAt: new Date().toISOString(),
        };
        void upsertOpenTabDoc(restoredTab)
          .then(() => {
            setSelectedTabId(deleted.id);
            showToast('Cuenta restaurada.', 'success');
          })
          .catch(() => {
            showToast('No se pudo restaurar la cuenta.', 'danger');
          });
      });
    } else {
      const prevOpenTabs = localState.openTabs;
      const prevActiveId = localState.activeTabId;
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.filter((t) => t.id !== tabId),
        activeTabId: nextActive,
      }));
      showToast('Cuenta cancelada.', 'neutral', () => {
        setLocalState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          openTabs: prevOpenTabs,
          activeTabId: prevActiveId,
        }));
        setSelectedTabId(prevActiveId);
        showToast('Cuenta restaurada.', 'success');
      });
    }
  };

  const handleAddProductToDraft = (product: Product) => {
    if (product.available === false) {
      showToast(`${product.nombre} no está disponible.`, 'warn');
      return;
    }
    const now = new Date().toISOString();
    let targetTab = openTabs.find((t) => t.id === selectedTabId) ?? openTabs[0] ?? null;

    if (!targetTab) {
      targetTab = {
        id: generateId('tab'),
        nombre: 'Mesa 1',
        serviceType: 'local',
        createdByUid: actorUid,
        createdByName: actorName,
        createdAt: now,
        updatedAt: now,
        items: [],
        draftItems: [],
      };
      setSelectedTabId(targetTab.id);
    }

    const currentDraft = targetTab.draftItems ?? [];
    const existingDraft = currentDraft.find(
      (i) => i.productId === product.id && !hasItemModifiers(i),
    );
    const confirmedQty = targetTab.items
      .filter((i) => i.productId === product.id)
      .reduce((s, i) => s + i.cantidad, 0);
    const nextDraftQty = (existingDraft?.cantidad ?? 0) + 1;
    const exceeded = confirmedQty + nextDraftQty > product.stock;

    const nextDraft: TabItem[] = existingDraft
      ? currentDraft.map((i) =>
          i === existingDraft
            ? {
                ...i,
                nombre: product.nombre,
                precioUsd: product.precioUsd,
                cantidad: nextDraftQty,
              }
            : i,
        )
      : [
          ...currentDraft,
          {
            productId: product.id,
            nombre: product.nombre,
            precioUsd: product.precioUsd,
            cantidad: 1,
            station: product.station,
            isQuickBeer: product.isQuickBeer,
          },
        ];

    const updatedTab: OpenTab = { ...targetTab, updatedAt: now, draftItems: nextDraft };

    if (useCloud) {
      void upsertOpenTabDoc(updatedTab).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
    } else {
      const exists = localState.openTabs.some((t) => t.id === updatedTab.id);
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: exists
          ? prev.openTabs.map((t) => (t.id === updatedTab.id ? updatedTab : t))
          : [...prev.openTabs, updatedTab],
        activeTabId: updatedTab.id,
      }));
    }

    if (exceeded) {
      showToast(`Supera stock (${product.stock} disp.)`, 'warn');
    }
  };

  const handleAddModifiedProductToDraft = (
    product: Product,
    selection: ModifiedOrderSelection,
  ) => {
    const now = new Date().toISOString();
    let targetTab = openTabs.find((t) => t.id === selectedTabId) ?? openTabs[0] ?? null;

    if (!targetTab) {
      targetTab = {
        id: generateId('tab'),
        nombre: 'Mesa 1',
        serviceType: 'local',
        createdByUid: actorUid,
        createdByName: actorName,
        createdAt: now,
        updatedAt: now,
        items: [],
        draftItems: [],
      };
      setSelectedTabId(targetTab.id);
    }

    const extrasSum = selection.extras.reduce((s, e) => s + e.priceUsd, 0);
    const unitUsd = round2(product.precioUsd + extrasSum);

    const newItem: TabItem = {
      lineId: generateId('line'),
      productId: product.id,
      nombre: product.nombre,
      precioUsd: unitUsd,
      cantidad: Math.max(1, selection.quantity),
      ...(selection.removed.length > 0 ? { removed: selection.removed } : {}),
      ...(selection.extras.length > 0 ? { extras: selection.extras } : {}),
      ...(selection.mixer ? { mixerLabel: selection.mixer.label } : {}),
      ...(selection.mixer && selection.mixer.deductions.length > 0
        ? { mixerDeductions: selection.mixer.deductions }
        : {}),
      ...(selection.note ? { note: selection.note } : {}),
      station: product.station,
      isQuickBeer: product.isQuickBeer,
    };

    const updatedTab: OpenTab = {
      ...targetTab,
      updatedAt: now,
      draftItems: [...(targetTab.draftItems ?? []), newItem],
    };

    if (useCloud) {
      void upsertOpenTabDoc(updatedTab).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
    } else {
      const exists = localState.openTabs.some((t) => t.id === updatedTab.id);
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: exists
          ? prev.openTabs.map((t) => (t.id === updatedTab.id ? updatedTab : t))
          : [...prev.openTabs, updatedTab],
        activeTabId: updatedTab.id,
      }));
    }
  };

  const handleAddProductDirect = (product: Product) => {
    if (product.available === false) {
      showToast(`${product.nombre} no está disponible.`, 'warn');
      return;
    }
    const now = new Date().toISOString();
    let targetTab = openTabs.find((t) => t.id === selectedTabId) ?? openTabs[0] ?? null;

    if (!targetTab) {
      targetTab = {
        id: generateId('tab'),
        nombre: 'Mesa 1',
        serviceType: 'local',
        createdByUid: actorUid,
        createdByName: actorName,
        createdAt: now,
        updatedAt: now,
        items: [],
      };
      setSelectedTabId(targetTab.id);
    }

    const existingIdx = targetTab.items.findIndex(
      (i) =>
        i.productId === product.id &&
        !hasItemModifiers(i) &&
        (i.prepStatus === undefined || i.prepStatus === 'pending' || Boolean(product.isQuickBeer)),
    );

    const nextItems: TabItem[] =
      existingIdx >= 0
        ? targetTab.items.map((i, idx) =>
            idx === existingIdx
              ? {
                  ...i,
                  nombre: product.nombre,
                  precioUsd: product.precioUsd,
                  cantidad: i.cantidad + 1,
                  orderedAt: now,
                }
              : i,
          )
        : [
            ...targetTab.items,
            {
              lineId: generateId('line'),
              productId: product.id,
              nombre: product.nombre,
              precioUsd: product.precioUsd,
              cantidad: 1,
              station: product.station,
              isQuickBeer: product.isQuickBeer,
              prepStatus: 'pending',
              orderedAt: now,
            },
          ];

    const totalInTab = nextItems
      .filter((i) => i.productId === product.id)
      .reduce((s, i) => s + i.cantidad, 0);
    const exceeded = totalInTab > product.stock;
    const updatedTab: OpenTab = { ...targetTab, updatedAt: now, items: nextItems };

    if (useCloud) {
      void upsertOpenTabDoc(updatedTab).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
      void incrementProductUsageDoc(product.id, 1).catch(() => undefined);
    } else {
      const exists = localState.openTabs.some((t) => t.id === updatedTab.id);
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) =>
          p.id === product.id ? { ...p, usageCount: p.usageCount + 1 } : p,
        ),
        openTabs: exists
          ? prev.openTabs.map((t) => (t.id === updatedTab.id ? updatedTab : t))
          : [...prev.openTabs, updatedTab],
        activeTabId: updatedTab.id,
      }));
    }

    if (exceeded) {
      showToast(`Supera stock (${product.stock} disp.)`, 'warn');
    }
  };

  const handleAddModifiedProductDirect = (
    product: Product,
    selection: ModifiedOrderSelection,
  ) => {
    const now = new Date().toISOString();
    let targetTab = openTabs.find((t) => t.id === selectedTabId) ?? openTabs[0] ?? null;

    if (!targetTab) {
      targetTab = {
        id: generateId('tab'),
        nombre: 'Mesa 1',
        serviceType: 'local',
        createdByUid: actorUid,
        createdByName: actorName,
        createdAt: now,
        updatedAt: now,
        items: [],
      };
      setSelectedTabId(targetTab.id);
    }

    const extrasSum = selection.extras.reduce((s, e) => s + e.priceUsd, 0);
    const unitUsd = round2(product.precioUsd + extrasSum);
    const qty = Math.max(1, selection.quantity);

    const newItem: TabItem = {
      lineId: generateId('line'),
      productId: product.id,
      nombre: product.nombre,
      precioUsd: unitUsd,
      cantidad: qty,
      ...(selection.removed.length > 0 ? { removed: selection.removed } : {}),
      ...(selection.extras.length > 0 ? { extras: selection.extras } : {}),
      ...(selection.mixer ? { mixerLabel: selection.mixer.label } : {}),
      ...(selection.mixer && selection.mixer.deductions.length > 0
        ? { mixerDeductions: selection.mixer.deductions }
        : {}),
      ...(selection.note ? { note: selection.note } : {}),
      station: product.station,
      isQuickBeer: product.isQuickBeer,
      prepStatus: 'pending',
      orderedAt: now,
    };

    const updatedTab: OpenTab = {
      ...targetTab,
      updatedAt: now,
      items: [...targetTab.items, newItem],
    };

    if (useCloud) {
      void upsertOpenTabDoc(updatedTab).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
      void incrementProductUsageDoc(product.id, qty).catch(() => undefined);
    } else {
      const exists = localState.openTabs.some((t) => t.id === updatedTab.id);
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) =>
          p.id === product.id ? { ...p, usageCount: p.usageCount + qty } : p,
        ),
        openTabs: exists
          ? prev.openTabs.map((t) => (t.id === updatedTab.id ? updatedTab : t))
          : [...prev.openTabs, updatedTab],
        activeTabId: updatedTab.id,
      }));
    }
  };

  const handleUpdateTabLineModifiers = (
    tabId: string,
    lineKey: string,
    product: Product,
    selection: ModifiedOrderSelection,
  ) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const now = new Date().toISOString();
    const extrasSum = selection.extras.reduce((s, e) => s + e.priceUsd, 0);
    const unitUsd = round2(product.precioUsd + extrasSum);

    const nextItems = target.items.map((item, idx) => {
      if (!matchesItemKey(item, idx, lineKey)) return item;
      const updatedItem: TabItem = {
        lineId: item.lineId,
        productId: item.productId,
        nombre: item.nombre,
        precioUsd: unitUsd,
        cantidad: Math.max(1, selection.quantity),
        station: item.station,
        isQuickBeer: item.isQuickBeer,
        prepStatus: item.prepStatus,
        orderedAt: item.orderedAt,
      };
      if (selection.removed.length > 0) updatedItem.removed = selection.removed;
      if (selection.extras.length > 0) updatedItem.extras = selection.extras;
      if (selection.mixer) {
        updatedItem.mixerLabel = selection.mixer.label;
        if (selection.mixer.deductions.length > 0) {
          updatedItem.mixerDeductions = selection.mixer.deductions;
        }
      }
      if (selection.note) updatedItem.note = selection.note;
      return updatedItem;
    });

    const updatedTab: OpenTab = { ...target, updatedAt: now, items: nextItems };
    if (useCloud) {
      void upsertOpenTabDoc(updatedTab).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updatedTab : t)),
      }));
    }
    showToast('Opciones actualizadas.', 'success');
  };

  const handleQuickDecrementProduct = (tabId: string, productId: string) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    let foundIdx = -1;
    for (let i = target.items.length - 1; i >= 0; i -= 1) {
      const item = target.items[i];
      if (
        item.productId === productId &&
        !hasItemModifiers(item) &&
        (item.prepStatus === undefined || item.prepStatus === 'pending')
      ) {
        foundIdx = i;
        break;
      }
    }
    if (foundIdx < 0) {
      for (let i = target.items.length - 1; i >= 0; i -= 1) {
        if (target.items[i].productId === productId) {
          foundIdx = i;
          break;
        }
      }
    }
    if (foundIdx < 0) return;
    const item = target.items[foundIdx];
    const key = item.lineId ?? `${item.productId}_${foundIdx}`;
    handleSetConfirmedItemQty(tabId, key, Math.max(0, item.cantidad - 1));
  };

  const handleOpenTabInComanda = (tabId: string) => {
    setSelectedTabId(tabId);
    if (!useCloud) {
      setLocalState((prev) => ({ ...prev, activeTabId: tabId }));
    }
    setActiveNav('comanda');
  };

  const handleCreateTabAndOpen = (name: string) => {
    handleCreateTab(name);
    setActiveNav('comanda');
  };

  const handleUpdateDraftQty = (tabId: string, itemKey: string, delta: number) => {
    const now = new Date().toISOString();
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const nextDraft = (target.draftItems ?? [])
      .map((item, idx) =>
        matchesItemKey(item, idx, itemKey)
          ? { ...item, cantidad: item.cantidad + delta }
          : item,
      )
      .filter((item) => item.cantidad > 0);
    const updated: OpenTab = {
      ...target,
      updatedAt: now,
      draftItems: nextDraft.length > 0 ? nextDraft : undefined,
    };
    if (useCloud) {
      void upsertOpenTabDoc(updated).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
    }
  };

  const handleDiscardDraft = (tabId: string) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const now = new Date().toISOString();
    const updated: OpenTab = { ...target, updatedAt: now, draftItems: undefined };

    if (useCloud) {
      void upsertOpenTabDoc(updated).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
      showToast('Ronda descartada.', 'neutral', () => {
        void upsertOpenTabDoc({ ...target, updatedAt: new Date().toISOString() }).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
        showToast('Ronda restaurada.', 'success');
      });
    } else {
      const prevOpenTabs = localState.openTabs;
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
      showToast('Ronda descartada.', 'neutral', () => {
        setLocalState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          openTabs: prevOpenTabs,
        }));
        showToast('Ronda restaurada.', 'success');
      });
    }
  };

  const handleRepeatLastRound = (tabId: string) => {
    const now = new Date().toISOString();
    const target = openTabs.find((t) => t.id === tabId);
    const lastRound = target?.lastRoundItems ?? [];
    if (!target || lastRound.length === 0) return;

    const productMap = new Map(products.map((p) => [p.id, p]));
    const mergedDraft = [...(target.draftItems ?? [])];
    for (const rItem of lastRound) {
      const live = productMap.get(rItem.productId);
      if (live && live.available === false) continue;
      const extrasSum = (rItem.extras ?? []).reduce((s, e) => s + e.priceUsd, 0);
      const freshName = live ? live.nombre : rItem.nombre;
      const freshPrice = live ? round2(live.precioUsd + extrasSum) : rItem.precioUsd;
      if (!hasItemModifiers(rItem)) {
        const idx = mergedDraft.findIndex(
          (i) => i.productId === rItem.productId && !hasItemModifiers(i),
        );
        if (idx >= 0) {
          mergedDraft[idx] = {
            ...mergedDraft[idx],
            nombre: freshName,
            precioUsd: freshPrice,
            cantidad: mergedDraft[idx].cantidad + rItem.cantidad,
          };
          continue;
        }
      }
      mergedDraft.push({
        ...rItem,
        lineId: hasItemModifiers(rItem) ? generateId('line') : undefined,
        nombre: freshName,
        precioUsd: freshPrice,
      });
    }

    const updated: OpenTab = { ...target, updatedAt: now, draftItems: mergedDraft };
    if (useCloud) {
      void upsertOpenTabDoc(updated).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
    }
  };

  const handleCommitDraftRound = (tabId: string) => {
    const target = openTabs.find((t) => t.id === tabId);
    const draft = target?.draftItems ?? [];
    if (!target || draft.length === 0) return;

    const now = new Date().toISOString();
    const addedUnits = draft.reduce((sum, item) => sum + item.cantidad, 0);
    const usageBump = new Map<string, number>();
    for (const item of draft) {
      usageBump.set(item.productId, (usageBump.get(item.productId) ?? 0) + item.cantidad);
    }

    const merged = [...target.items];
    for (const dItem of draft) {
      const keepSeparate =
        hasItemModifiers(dItem) || dItem.station === 'cocina' || !dItem.isQuickBeer;
      if (!keepSeparate) {
        const idx = merged.findIndex(
          (i) => i.productId === dItem.productId && !hasItemModifiers(i),
        );
        if (idx >= 0) {
          merged[idx] = {
            ...merged[idx],
            nombre: dItem.nombre,
            precioUsd: dItem.precioUsd,
            cantidad: merged[idx].cantidad + dItem.cantidad,
            prepStatus: 'pending',
            orderedAt: now,
          };
          continue;
        }
      }
      merged.push({
        ...dItem,
        lineId: dItem.lineId ?? generateId('line'),
        prepStatus: 'pending',
        orderedAt: now,
      });
    }

    const updatedTab: OpenTab = {
      ...target,
      updatedAt: now,
      items: merged,
      draftItems: undefined,
      lastRoundItems: draft.map((d) => ({ ...d })),
    };

    if (useCloud) {
      void upsertOpenTabDoc(updatedTab).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
      for (const [prodId, inc] of usageBump.entries()) {
        void incrementProductUsageDoc(prodId, inc).catch(() => undefined);
      }
      if (addedUnits > 0) {
        showToast(`Ronda confirmada (+${addedUnits} uds).`, 'success', () => {
          void upsertOpenTabDoc({ ...target, updatedAt: new Date().toISOString() }).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
          showToast('Ronda deshecha.', 'neutral');
        });
      }
    } else {
      const prevOpenTabs = localState.openTabs;
      const prevProducts = localState.products;
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) => {
          const inc = usageBump.get(p.id);
          return inc ? { ...p, usageCount: p.usageCount + inc } : p;
        }),
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updatedTab : t)),
      }));
      if (addedUnits > 0) {
        showToast(`Ronda confirmada (+${addedUnits} uds).`, 'success', () => {
          setLocalState((prev) => ({
            ...prev,
            updatedAt: new Date().toISOString(),
            openTabs: prevOpenTabs,
            products: prevProducts,
          }));
          showToast('Ronda deshecha.', 'neutral');
        });
      }
    }
  };

  const handleSetConfirmedItemQty = (tabId: string, itemKey: string, nextQty: number) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const now = new Date().toISOString();
    const safeQty = Math.max(0, Math.floor(nextQty));
    const nextItems =
      safeQty === 0
        ? target.items.filter((i, idx) => !matchesItemKey(i, idx, itemKey))
        : target.items.map((i, idx) =>
            matchesItemKey(i, idx, itemKey) ? { ...i, cantidad: safeQty } : i,
          );
    const updated: OpenTab = { ...target, updatedAt: now, items: nextItems };

    if (useCloud) {
      void upsertOpenTabDoc(updated).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
      showToast(safeQty === 0 ? 'Producto quitado.' : 'Cantidad actualizada.', 'success', () => {
        void upsertOpenTabDoc({ ...target, updatedAt: new Date().toISOString() }).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
        showToast('Cambio deshecho.', 'neutral');
      });
    } else {
      const prevOpenTabs = localState.openTabs;
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
      showToast(safeQty === 0 ? 'Producto quitado.' : 'Cantidad actualizada.', 'success', () => {
        setLocalState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          openTabs: prevOpenTabs,
        }));
        showToast('Cambio deshecho.', 'neutral');
      });
    }
  };

  const handleSplitTabItems = (
    fromTabId: string,
    moves: ReadonlyArray<{ lineKey: string; quantity: number }>,
    target: { kind: 'existing'; tabId: string } | { kind: 'new'; name: string },
  ) => {
    const now = new Date().toISOString();
    const sourceTab = openTabs.find((t) => t.id === fromTabId);
    if (!sourceTab) return;

    const { movedItems, nextSourceItems, totalMoved } = splitTabItemsByLineKey(
      sourceTab.items,
      moves,
    );

    if (movedItems.length === 0) return;

    const destinationLabel =
      target.kind === 'existing'
        ? (openTabs.find((t) => t.id === target.tabId)?.nombre ?? '')
        : target.name.trim() || 'Cuenta separada';

    const updatedSource: OpenTab = { ...sourceTab, updatedAt: now, items: nextSourceItems };

    if (useCloud) {
      void upsertOpenTabDoc(updatedSource).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
      if (target.kind === 'existing') {
        const destTab = openTabs.find((t) => t.id === target.tabId);
        if (destTab) {
          const merged = [...destTab.items];
          for (const mItem of movedItems) {
            if (!hasItemModifiers(mItem)) {
              const idx = merged.findIndex(
                (i) => i.productId === mItem.productId && !hasItemModifiers(i),
              );
              if (idx >= 0) {
                merged[idx] = { ...merged[idx], cantidad: merged[idx].cantidad + mItem.cantidad };
                continue;
              }
            }
            merged.push({ ...mItem, lineId: generateId('line') });
          }
          void upsertOpenTabDoc({ ...destTab, updatedAt: now, items: merged }).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
        }
      } else {
        const createdTab: OpenTab = {
          id: generateId('tab'),
          nombre: destinationLabel,
          serviceType: sourceTab.serviceType ?? 'local',
          createdByUid: actorUid,
          createdByName: actorName,
          createdAt: now,
          updatedAt: now,
          items: movedItems,
        };
        void upsertOpenTabDoc(createdTab).catch(() => { showToast('No se pudo guardar la cuenta.', 'danger'); });
      }
      if (destinationLabel && totalMoved > 0) {
        showToast(`Movidas ${totalMoved} uds a ${destinationLabel}.`, 'success');
      }
    } else {
      const prevOpenTabs = localState.openTabs;
      setLocalState((prev) => {
        let nextTabs = prev.openTabs.map((tab) => (tab.id === fromTabId ? updatedSource : tab));
        if (target.kind === 'existing') {
          nextTabs = nextTabs.map((tab) => {
            if (tab.id !== target.tabId) return tab;
            const merged = [...tab.items];
            for (const mItem of movedItems) {
              const idx = merged.findIndex(
                (i) => i.productId === mItem.productId && !hasItemModifiers(i),
              );
              if (idx >= 0 && !hasItemModifiers(mItem)) {
                merged[idx] = { ...merged[idx], cantidad: merged[idx].cantidad + mItem.cantidad };
              } else {
                merged.push({ ...mItem });
              }
            }
            return { ...tab, updatedAt: now, items: merged };
          });
        } else {
          const createdTab: OpenTab = {
            id: generateId('tab'),
            nombre: destinationLabel,
            serviceType: sourceTab.serviceType ?? 'local',
            createdAt: now,
            updatedAt: now,
            items: movedItems,
          };
          nextTabs = [...nextTabs, createdTab];
        }
        return { ...prev, updatedAt: now, openTabs: nextTabs };
      });
      if (destinationLabel && totalMoved > 0) {
        showToast(`Movidas ${totalMoved} uds a ${destinationLabel}.`, 'success', () => {
          setLocalState((prev) => ({
            ...prev,
            updatedAt: new Date().toISOString(),
            openTabs: prevOpenTabs,
          }));
          showToast('Separación deshecha.', 'neutral');
        });
      }
    }
  };

  // --- Station Queues (Cocina & Barra) ---
  const handleUpdateItemPrepStatus = (tabId: string, lineKey: string, nextStatus: PrepStatus) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const now = new Date().toISOString();
    const updated: OpenTab = {
      ...target,
      updatedAt: now,
      items: target.items.map((item, idx) =>
        matchesItemKey(item, idx, lineKey) ? { ...item, prepStatus: nextStatus } : item,
      ),
    };
    if (useCloud) {
      void updateOpenTabItemsDoc(tabId, updated.items, now).catch(() => {
        showToast('No se pudo actualizar el estado.', 'danger');
      });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
    }
  };

  const handleCancelPendingItem = (tabId: string, lineKey: string) => {
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    const now = new Date().toISOString();
    const updated: OpenTab = {
      ...target,
      updatedAt: now,
      items: target.items.filter((item, idx) => !matchesItemKey(item, idx, lineKey)),
    };
    if (useCloud) {
      void updateOpenTabItemsDoc(tabId, updated.items, now).catch(() => {
        showToast('No se pudo cancelar el pedido.', 'danger');
      });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        openTabs: prev.openTabs.map((t) => (t.id === tabId ? updated : t)),
      }));
    }
    showToast('Pedido cancelado antes de preparar.', 'neutral');
  };

  const handleReportItemWaste = (tab: OpenTab, item: TabItem, lineKey: string) => {
    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = getBusinessDayKey(now, settings.shiftCutoffHour);

    // 1. Remove item from open tab
    const updatedTab: OpenTab = {
      ...tab,
      updatedAt: nowIso,
      items: tab.items.filter((i, idx) => !matchesItemKey(i, idx, lineKey)),
    };

    // 2. Deduct stock for ruined/returned item (plus mixer deductions if any)
    const deductions = new Map<string, number>();
    deductions.set(item.productId, (deductions.get(item.productId) ?? 0) + item.cantidad);
    for (const md of item.mixerDeductions ?? []) {
      deductions.set(md.productId, (deductions.get(md.productId) ?? 0) + md.qty * item.cantidad);
    }

    const log: WasteLog = {
      id: generateId('waste'),
      dayKey,
      area: item.station === 'cocina' ? 'cocina' : 'barra',
      source: 'cuenta',
      tabName: tab.nombre,
      itemName: item.nombre,
      quantity: item.cantidad,
      unit: 'uds',
      reason: 'Devuelto / dañado',
      note: buildItemNoteSummary(item),
      valueUsd: round2(item.precioUsd * item.cantidad),
      reportedByUid: actorUid,
      reportedByName: actorName,
      createdAt: nowIso,
    };

    if (useCloud) {
      void updateOpenTabItemsDoc(tab.id, updatedTab.items, nowIso).catch(() => {
        showToast('No se pudo quitar el producto de la cuenta.', 'danger');
      });
      void saveWasteLogDoc(log).catch(() => { showToast('No se pudo registrar la merma.', 'danger'); });
      const txItems: Array<{ productId: string; sold: number }> = [];
      for (const [prodId, qty] of deductions.entries()) {
        const prod = products.find((p) => p.id === prodId);
        if (!prod) continue;
        const canAdjustProd =
          permissions.isAdmin ||
          permissions.canCharge ||
          (permissions.canCocinero && prod.station === 'cocina') ||
          (permissions.canBartender && prod.station !== 'cocina');
        if (canAdjustProd) {
          txItems.push({ productId: prod.id, sold: qty });
        }
      }
      if (txItems.length > 0) {
        void decrementProductsStockTx(txItems).catch(() => undefined);
      }
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        openTabs: prev.openTabs.map((t) => (t.id === tab.id ? updatedTab : t)),
        products: prev.products.map((p) => {
          const dec = deductions.get(p.id);
          return dec ? { ...p, stock: Math.max(0, p.stock - dec) } : p;
        }),
      }));
      setLocalWasteLogs((prev) => [log, ...prev]);
    }

    showToast(`Merma registrada: ${item.cantidad}× ${item.nombre}.`, 'warn');
  };

  // --- Shared Closing Helper (Paid or Debt) ---
  const closeTabInternal = async (
    tabId: string,
    payload:
      | {
          status: 'paid';
          payments: PaymentAllocation[];
          tipUsd: number;
          tipBs: number;
          tipChannelId?: PaymentChannelId;
          receiptUploads?: PendingReceiptUpload[];
        }
      | {
          status: 'debt';
          debtNote: string;
        },
  ): Promise<boolean> => {
    if (closingTabIdsRef.current.has(tabId)) return false;
    const tab = openTabs.find((t) => t.id === tabId);
    if (!tab || tab.items.length === 0) return false;

    closingTabIdsRef.current.add(tabId);
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const dayKey = getBusinessDayKey(now, settings.shiftCutoffHour);
      const rateSnapshot = settings.bcvRate;
      const productMap = new Map(products.map((p) => [p.id, p]));

      const closedItems = tab.items.map((item) => {
        const liveProduct = productMap.get(item.productId);
        const extrasSum = (item.extras ?? []).reduce((s, e) => s + e.priceUsd, 0);
        const unitUsd = liveProduct ? round2(liveProduct.precioUsd + extrasSum) : item.precioUsd;
        const nombre = liveProduct ? liveProduct.nombre : item.nombre;
        const subtotalUsd = round2(unitUsd * item.cantidad);
        const subtotalBs = usdToBs(subtotalUsd, rateSnapshot);
        const noteSummary = buildItemNoteSummary(item);
        return {
          productId: item.productId,
          nombre,
          cantidad: item.cantidad,
          precioUnitarioUsd: unitUsd,
          subtotalUsd,
          subtotalBs,
          ...(noteSummary ? { noteSummary } : {}),
        };
      });

      const deliveryFeeUsd =
        tab.serviceType === 'delivery' ? round2(Math.max(0, tab.deliveryFeeUsd ?? 0)) : 0;
      const totalUsd = round2(
        closedItems.reduce((sum, i) => sum + i.subtotalUsd, 0) + deliveryFeeUsd,
      );
      const totalBs = usdToBs(totalUsd, rateSnapshot);

      const inheritedKind =
        tab.kind === 'detallado' || normalizeText(tab.nombre).startsWith('detallado')
          ? ('detallado' as const)
          : undefined;

      const sanitizedPayments =
        payload.status === 'paid'
          ? totalUsd === 0 && totalBs === 0
            ? []
            : normalizeBalancedAllocations(payload.payments, totalUsd, totalBs)
          : [];

      const { linkedPayments, receipts } =
        payload.status === 'paid' && sanitizedPayments.length > 0
          ? prepareReceipts(sanitizedPayments, payload.receiptUploads, {
              dayKey,
              tabName: tab.nombre,
              nowIso,
            })
          : { linkedPayments: [], receipts: [] };

      const closedRecord: ClosedTab =
        payload.status === 'debt'
          ? {
              id: generateId('debt'),
              nombre: tab.nombre,
              ...(inheritedKind ? { kind: inheritedKind } : {}),
              ...(tab.serviceType ? { serviceType: tab.serviceType } : {}),
              ...(deliveryFeeUsd > 0 ? { deliveryFeeUsd } : {}),
              closedAt: nowIso,
              dayKey,
              bcvRateSnapshot: rateSnapshot,
              status: 'debt',
              payments: [],
              tipUsd: 0,
              tipBs: 0,
              debtNote: payload.debtNote || undefined,
              closedByUid: actorUid,
              closedByName: actorName,
              totalUsd,
              totalBs,
              items: closedItems,
            }
          : {
              id: generateId('sale'),
              nombre: tab.nombre,
              ...(inheritedKind ? { kind: inheritedKind } : {}),
              ...(tab.serviceType ? { serviceType: tab.serviceType } : {}),
              ...(deliveryFeeUsd > 0 ? { deliveryFeeUsd } : {}),
              closedAt: nowIso,
              dayKey,
              bcvRateSnapshot: rateSnapshot,
              status: 'paid',
              payments: linkedPayments,
              tipUsd: round2(payload.tipUsd),
              tipBs: round2(payload.tipBs),
              tipChannelId: payload.tipChannelId,
              closedByUid: actorUid,
              closedByName: actorName,
              totalUsd,
              totalBs,
              items: closedItems,
            };

      // Deduct stock ONLY on closing (paid or debt) — including bottle service mixers!
      const soldQuantities = new Map<string, number>();
      for (const item of tab.items) {
        soldQuantities.set(item.productId, (soldQuantities.get(item.productId) ?? 0) + item.cantidad);
        for (const md of item.mixerDeductions ?? []) {
          soldQuantities.set(
            md.productId,
            (soldQuantities.get(md.productId) ?? 0) + md.qty * item.cantidad,
          );
        }
      }

      const remainingOpenTabs = openTabs.filter((t) => t.id !== tabId);
      const nextActiveTabId = remainingOpenTabs[0]?.id ?? null;
      const doneMsg =
        payload.status === 'debt'
          ? `Deuda registrada: ${tab.nombre} (${formatUsd(totalUsd)})`
          : `Cobrada ${tab.nombre}: ${formatUsd(totalUsd)}`;
      const doneTone = payload.status === 'debt' ? 'warn' : 'success';

      if (useCloud) {
        try {
          await closeOpenTabAtomicDoc(closedRecord, tabId, receipts);
          setSelectedTabId(nextActiveTabId);
          const txItems = Array.from(soldQuantities.entries()).map(([productId, sold]) => ({
            productId,
            sold,
          }));
          if (txItems.length > 0) {
            void decrementProductsStockTx(txItems).catch(() => undefined);
          }
          showToast(doneMsg, doneTone);
          return true;
        } catch (err: unknown) {
          console.error('[Comanda] closeOpenTabAtomicDoc:', err);
          const code =
            err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
          showToast(
            code ? `No se pudo cerrar la cuenta (${code}).` : 'No se pudo cerrar la cuenta.',
            'danger',
          );
          return false;
        }
      }

      if (receipts.length > 0) {
        setLocalReceipts((prev) => {
          const next = { ...prev };
          for (const r of receipts) next[r.id] = r;
          return next;
        });
      }
      setSelectedTabId(nextActiveTabId);
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        products: prev.products.map((p) => {
          const sold = soldQuantities.get(p.id);
          return sold ? { ...p, stock: Math.max(0, p.stock - sold) } : p;
        }),
        openTabs: remainingOpenTabs,
        closedTabs: [closedRecord, ...prev.closedTabs],
        activeTabId: nextActiveTabId,
      }));
      showToast(doneMsg, doneTone);
      return true;
    } finally {
      closingTabIdsRef.current.delete(tabId);
    }
  };

  const handleCloseTabPaid = (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ): Promise<boolean> =>
    closeTabInternal(tabId, {
      status: 'paid',
      payments,
      tipUsd,
      tipBs,
      tipChannelId,
      receiptUploads,
    });

  const handleCloseTabAsDebt = (tabId: string, debtNote: string): Promise<boolean> =>
    closeTabInternal(tabId, { status: 'debt', debtNote });

  // Direct partial checkout ("Pago solo lo mío") without manually splitting the table
  const handlePartialPayTab = async (
    tabId: string,
    moves: ReadonlyArray<{ lineKey: string; quantity: number }>,
    payerName: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ): Promise<boolean> => {
    if (closingTabIdsRef.current.has(tabId)) return false;
    const tab = openTabs.find((t) => t.id === tabId);
    if (!tab || tab.items.length === 0) return false;

    const rateSnapshot = settings.bcvRate;
    const plan = buildPartialCheckoutPlan({
      tab,
      moves,
      products,
      bcvRate: rateSnapshot,
      payerName,
    });
    if (plan.totalMoved === 0) return false;

    closingTabIdsRef.current.add(tabId);
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const dayKey = getBusinessDayKey(now, settings.shiftCutoffHour);

      const normalizedPayments =
        plan.totalUsd === 0 && plan.totalBs === 0
          ? []
          : normalizeBalancedAllocations(payments, plan.totalUsd, plan.totalBs);

      const { linkedPayments, receipts } =
        normalizedPayments.length > 0
          ? prepareReceipts(normalizedPayments, receiptUploads, {
              dayKey,
              tabName: plan.ticketName,
              nowIso,
            })
          : { linkedPayments: [], receipts: [] };

      const inheritedKind =
        tab.kind === 'detallado' || normalizeText(tab.nombre).startsWith('detallado')
          ? ('detallado' as const)
          : undefined;

      const closedRecord: ClosedTab = {
        id: generateId('sale'),
        nombre: plan.ticketName,
        ...(inheritedKind ? { kind: inheritedKind } : {}),
        ...(tab.serviceType ? { serviceType: tab.serviceType } : {}),
        ...(plan.deliveryFeeUsd > 0 ? { deliveryFeeUsd: plan.deliveryFeeUsd } : {}),
        closedAt: nowIso,
        dayKey,
        bcvRateSnapshot: rateSnapshot,
        status: 'paid',
        payments: linkedPayments,
        tipUsd: round2(tipUsd),
        tipBs: round2(tipBs),
        tipChannelId: tipUsd > 0 ? tipChannelId : undefined,
        closedByUid: actorUid,
        closedByName: actorName,
        totalUsd: plan.totalUsd,
        totalBs: plan.totalBs,
        items: plan.closedItems,
      };

      const updatedOpenTab: OpenTab = {
        ...tab,
        updatedAt: nowIso,
        items: plan.nextSourceItems,
      };

      const remainingOpenTabs = plan.isFullClose
        ? openTabs.filter((t) => t.id !== tabId)
        : openTabs.map((t) => (t.id === tabId ? updatedOpenTab : t));
      const nextActiveTabId = plan.isFullClose ? (remainingOpenTabs[0]?.id ?? null) : tabId;
      const doneMsg = plan.isFullClose
        ? `Cobrada ${plan.ticketName}: ${formatUsd(plan.totalUsd)}`
        : `Cobro parcial: ${plan.ticketName} (${formatUsd(plan.totalUsd)})`;

      if (useCloud) {
        try {
          if (plan.isFullClose) {
            await closeOpenTabAtomicDoc(closedRecord, tabId, receipts);
            setSelectedTabId(nextActiveTabId);
          } else {
            await partialPayOpenTabAtomicDoc(closedRecord, updatedOpenTab, receipts);
          }
          if (plan.soldQuantities.length > 0) {
            void decrementProductsStockTx(plan.soldQuantities).catch(() => undefined);
          }
          showToast(doneMsg, 'success');
          return true;
        } catch (err: unknown) {
          console.error('[Comanda] partialPayOpenTab:', err);
          const code =
            err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
          showToast(
            code ? `No se pudo cobrar (${code}).` : 'No se pudo registrar el cobro parcial.',
            'danger',
          );
          return false;
        }
      }

      if (receipts.length > 0) {
        setLocalReceipts((prev) => {
          const next = { ...prev };
          for (const r of receipts) next[r.id] = r;
          return next;
        });
      }
      const soldMap = new Map(plan.soldQuantities.map((s) => [s.productId, s.sold]));
      setSelectedTabId(nextActiveTabId);
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        products: prev.products.map((p) => {
          const sold = soldMap.get(p.id);
          return sold ? { ...p, stock: Math.max(0, p.stock - sold) } : p;
        }),
        openTabs: remainingOpenTabs,
        closedTabs: [closedRecord, ...prev.closedTabs],
        activeTabId: nextActiveTabId,
      }));
      showToast(doneMsg, 'success');
      return true;
    } finally {
      closingTabIdsRef.current.delete(tabId);
    }
  };

  // Immediate walk-up sale ("Detallado")
  const handleQuickDetailedSale = async (
    items: TabItem[],
    note: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ): Promise<boolean> => {
    if (items.length === 0) return false;

    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = getBusinessDayKey(now, settings.shiftCutoffHour);
    const rateSnapshot = settings.bcvRate;

    // Use the confirmed item price & label shown in DetailedSaleSheet so totals always
    // match the payment allocations the cashier just confirmed (avoiding rule mismatches
    // if a product price changed while the sheet was open).
    const closedItems = items.map((item) => {
      const unitUsd = round2(Math.max(0, item.precioUsd));
      const subtotalUsd = round2(unitUsd * item.cantidad);
      const subtotalBs = usdToBs(subtotalUsd, rateSnapshot);
      return {
        productId: item.productId,
        nombre: item.nombre,
        cantidad: item.cantidad,
        precioUnitarioUsd: unitUsd,
        subtotalUsd,
        subtotalBs,
      };
    });

    const totalUsd = round2(closedItems.reduce((sum, i) => sum + i.subtotalUsd, 0));
    const totalBs = usdToBs(totalUsd, rateSnapshot);
    const label = note ? `Detallado · ${note}` : 'Detallado';

    const sanitizedPayments =
      totalUsd === 0 && totalBs === 0
        ? []
        : normalizeBalancedAllocations(payments, totalUsd, totalBs);

    const { linkedPayments, receipts } =
      sanitizedPayments.length > 0
        ? prepareReceipts(sanitizedPayments, receiptUploads, {
            dayKey,
            tabName: label,
            nowIso,
          })
        : { linkedPayments: [], receipts: [] };

    const closedRecord: ClosedTab = {
      id: generateId('det'),
      nombre: label,
      kind: 'detallado',
      closedAt: nowIso,
      dayKey,
      bcvRateSnapshot: rateSnapshot,
      status: 'paid',
      payments: linkedPayments,
      tipUsd: round2(tipUsd),
      tipBs: round2(tipBs),
      tipChannelId,
      closedByUid: actorUid,
      closedByName: actorName,
      totalUsd,
      totalBs,
      items: closedItems,
    };

    const soldQty = new Map<string, number>();
    for (const item of items) {
      soldQty.set(item.productId, (soldQty.get(item.productId) ?? 0) + item.cantidad);
    }

    if (useCloud) {
      try {
        await saveClosedTabDoc(closedRecord, receipts);
        const txItems = Array.from(soldQty.entries()).map(([productId, sold]) => ({
          productId,
          sold,
          usageDelta: sold,
        }));
        if (txItems.length > 0) {
          void decrementProductsStockTx(txItems).catch(() => undefined);
        }
        showToast(`Detallado cobrado: ${formatUsd(totalUsd)}`, 'success');
        return true;
      } catch (err: unknown) {
        console.error('[Comanda] saveClosedTabDoc (detallado):', err);
        const code =
          err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
        showToast(
          code === 'permission-denied'
            ? 'No se pudo registrar el detallado (sin permiso o validación).'
            : 'No se pudo registrar el detallado.',
          'danger',
        );
        return false;
      }
    }

    if (receipts.length > 0) {
      setLocalReceipts((prev) => {
        const next = { ...prev };
        for (const r of receipts) next[r.id] = r;
        return next;
      });
    }

    const prevProducts = localState.products;
    const prevClosedTabs = localState.closedTabs;
    setLocalState((prev) => ({
      ...prev,
      updatedAt: nowIso,
      products: prev.products.map((p) => {
        const sold = soldQty.get(p.id);
        if (!sold) return p;
        return {
          ...p,
          stock: Math.max(0, p.stock - sold),
          usageCount: p.usageCount + sold,
        };
      }),
      closedTabs: [closedRecord, ...prev.closedTabs],
    }));
    showToast(`Detallado cobrado: ${formatUsd(totalUsd)}`, 'success', () => {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        products: prevProducts,
        closedTabs: prevClosedTabs,
      }));
      showToast('Cobro detallado deshecho.', 'neutral');
    });
    return true;
  };

  // Manual invoicing verification toggle for juridical payments (Vzla Jurídico / Bancamiga Jurídico)
  const handleToggleJuridicoCheck = (entry: JuridicoPaymentEntry, checked: boolean) => {
    const record: JuridicoCheck = {
      id: entry.checkId,
      tabId: entry.tabId,
      dayKey: entry.dayKey,
      channelId: entry.channelId,
      checked,
      checkedAt: new Date().toISOString(),
      checkedByUid: actorUid,
      checkedByName: actorName,
    };

    if (useCloud) {
      void saveJuridicoCheckDoc(record)
        .then(() => {
          showToast(
            checked ? 'Marcado como facturado.' : 'Marcado como pendiente.',
            checked ? 'success' : 'neutral',
          );
        })
        .catch((err: unknown) => {
          console.error('[Comanda] saveJuridicoCheckDoc:', err);
          showToast('No se pudo actualizar el estado jurídico.', 'danger');
        });
    } else {
      setLocalJuridicoChecks((prev) => {
        const next = { ...prev, [record.id]: record };
        try {
          window.localStorage.setItem('comanda_local_juridico_checks_v1', JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
      showToast(
        checked ? 'Marcado como facturado.' : 'Marcado como pendiente.',
        checked ? 'success' : 'neutral',
      );
    }
  };

  // Settle an existing debt
  const handleSettleDebt = async (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ): Promise<boolean> => {
    if (closingTabIdsRef.current.has(tabId)) return false;
    const target = closedTabs.find((t) => t.id === tabId && t.status === 'debt');
    if (!target) return false;
    closingTabIdsRef.current.add(tabId);
    try {
      const nowIso = new Date().toISOString();
      const sanitizedPayments =
        target.totalUsd === 0 && target.totalBs === 0
          ? []
          : normalizeBalancedAllocations(payments, target.totalUsd, target.totalBs);
      const { linkedPayments, receipts } =
        sanitizedPayments.length > 0
          ? prepareReceipts(sanitizedPayments, receiptUploads, {
              dayKey: target.dayKey,
              tabName: target.nombre,
              nowIso,
            })
          : { linkedPayments: [], receipts: [] };

      const settled: ClosedTab = {
        ...target,
        status: 'paid',
        payments: linkedPayments,
        tipUsd: round2(target.tipUsd + tipUsd),
        tipBs: round2(target.tipBs + tipBs),
        tipChannelId: tipUsd > 0 ? tipChannelId : target.tipChannelId,
        settledAt: nowIso,
      };

      if (useCloud) {
        try {
          await settleClosedTabDebtDoc(
            tabId,
            {
              payments: linkedPayments,
              tipUsd: settled.tipUsd,
              tipBs: settled.tipBs,
              tipChannelId: settled.tipChannelId,
              settledAt: nowIso,
            },
            receipts,
          );
          showToast(`Deuda liquidada: ${target.nombre}.`, 'success');
          return true;
        } catch (err: unknown) {
          console.error('[Comanda] settleClosedTabDebtDoc:', err);
          const code =
            err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
          showToast(
            code ? `No se pudo liquidar la deuda (${code}).` : 'No se pudo liquidar la deuda.',
            'danger',
          );
          return false;
        }
      }

      if (receipts.length > 0) {
        setLocalReceipts((prev) => {
          const next = { ...prev };
          for (const r of receipts) next[r.id] = r;
          return next;
        });
      }
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        closedTabs: prev.closedTabs.map((t) => (t.id === tabId ? settled : t)),
      }));
      showToast(`Deuda liquidada: ${target.nombre}.`, 'success');
      return true;
    } finally {
      closingTabIdsRef.current.delete(tabId);
    }
  };

  // Edit payment channel(s) on an already-paid closed tab (Boss/Admin or local mode)
  const handleUpdateClosedTabPayments = async (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ): Promise<boolean> => {
    if (!permissions.isAdmin) return false;
    const target = closedTabs.find((t) => t.id === tabId && t.status === 'paid');
    if (!target) return false;
    const nowIso = new Date().toISOString();
    const sanitizedPayments =
      target.totalUsd === 0 && target.totalBs === 0
        ? []
        : normalizeBalancedAllocations(payments, target.totalUsd, target.totalBs);
    const { linkedPayments, receipts } =
      sanitizedPayments.length > 0
        ? prepareReceipts(sanitizedPayments, receiptUploads, {
            dayKey: target.dayKey,
            tabName: target.nombre,
            nowIso,
          })
        : { linkedPayments: [], receipts: [] };
    const updated = updateClosedTabPayments(target, linkedPayments, {
      tipUsd,
      tipBs,
      tipChannelId,
    });

    if (useCloud) {
      try {
        await saveClosedTabDoc(updated, receipts);
        showToast(`Forma de pago actualizada: ${target.nombre}.`, 'success');
        return true;
      } catch (err: unknown) {
        console.error('[Comanda] saveClosedTabDoc (editPayment):', err);
        const code =
          err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
        showToast(
          code ? `No se pudo guardar el cambio de pago (${code}).` : 'No se pudo guardar el cambio de pago.',
          'danger',
        );
        return false;
      }
    }

    if (receipts.length > 0) {
      setLocalReceipts((prev) => {
        const next = { ...prev };
        for (const r of receipts) next[r.id] = r;
        return next;
      });
    }
    setLocalState((prev) => ({
      ...prev,
      updatedAt: nowIso,
      closedTabs: prev.closedTabs.map((t) => (t.id === tabId ? updated : t)),
    }));
    showToast(`Forma de pago actualizada: ${target.nombre}.`, 'success');
    return true;
  };

  // --- Inventory CRUD (Menu Products + Role-Scoped StockItems + Waste + Internal) ---
  const handleAddProduct = (data: Omit<Product, 'id' | 'usageCount'>) => {
    const now = new Date().toISOString();
    const nextProduct: Product = {
      ...data,
      id: generateId('prod'),
      usageCount: 0,
      available: data.available ?? true,
    };
    if (useCloud) {
      void upsertProductDoc(nextProduct)
        .then(() => showToast(`Producto "${data.nombre}" creado.`, 'success'))
        .catch(() => showToast('No se pudo crear el producto.', 'danger'));
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: [nextProduct, ...prev.products],
      }));
      showToast(`Producto "${data.nombre}" creado.`, 'success');
    }
  };

  const handleUpdateProduct = (id: string, data: Omit<Product, 'id' | 'usageCount'>) => {
    const now = new Date().toISOString();
    const existing = products.find((p) => p.id === id);
    if (!existing) return;
    const updatedProduct: Product = { ...existing, ...data };
    if (useCloud) {
      void upsertProductDoc(updatedProduct)
        .then(() => {
          // Keep open tabs / station queues in sync when a product is renamed or repriced
          for (const tab of openTabs) {
            const hasMatch =
              tab.items.some((i) => i.productId === id) ||
              Boolean(tab.draftItems?.some((i) => i.productId === id));
            if (!hasMatch) continue;
            const syncedTab: OpenTab = {
              ...tab,
              updatedAt: now,
              items: tab.items.map((item) =>
                item.productId === id
                  ? { ...item, nombre: data.nombre, precioUsd: data.precioUsd }
                  : item,
              ),
              ...(tab.draftItems
                ? {
                    draftItems: tab.draftItems.map((item) =>
                      item.productId === id
                        ? { ...item, nombre: data.nombre, precioUsd: data.precioUsd }
                        : item,
                    ),
                  }
                : {}),
            };
            void upsertOpenTabDoc(syncedTab).catch(() => undefined);
          }
        })
        .catch(() => {
          showToast('No se pudo actualizar el producto.', 'danger');
        });
    } else {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) => (p.id === id ? updatedProduct : p)),
        openTabs: prev.openTabs.map((tab) => ({
          ...tab,
          items: tab.items.map((item) =>
            item.productId === id
              ? { ...item, nombre: data.nombre, precioUsd: data.precioUsd }
              : item,
          ),
          ...(tab.draftItems
            ? {
                draftItems: tab.draftItems.map((item) =>
                  item.productId === id
                    ? { ...item, nombre: data.nombre, precioUsd: data.precioUsd }
                    : item,
                ),
              }
            : {}),
        })),
      }));
    }
    showToast(`"${data.nombre}" actualizado.`, 'success');
  };

  const handleDeleteProduct = (id: string) => {
    if (useCloud) {
      void deleteProductDoc(id)
        .then(() => showToast('Producto eliminado del inventario.', 'neutral'))
        .catch(() => showToast('No se pudo eliminar el producto.', 'danger'));
    } else {
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.filter((p) => p.id !== id),
      }));
      showToast('Producto eliminado del inventario.', 'neutral');
    }
  };

  const handleAdjustStock = (id: string, delta: number) => {
    const existing = products.find((p) => p.id === id);
    if (!existing) return;
    if (useCloud) {
      void adjustProductStockTx(existing.id, delta).catch(() => {
        showToast('No se pudo ajustar el stock.', 'danger');
      });
    } else {
      const nextStock = Math.max(0, existing.stock + delta);
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) => (p.id === id ? { ...p, stock: nextStock } : p)),
      }));
    }
  };

  const handleSetStock = (id: string, stock: number) => {
    const existing = products.find((p) => p.id === id);
    if (!existing) return;
    const nextStock = Math.max(0, Math.floor(stock));
    if (useCloud) {
      void updateProductStockDoc(existing.id, nextStock).catch(() => {
        showToast('No se pudo actualizar el stock.', 'danger');
      });
    } else {
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) => (p.id === id ? { ...p, stock: nextStock } : p)),
      }));
    }
  };

  const handleToggleProductAvailable = (productId: string) => {
    const existing = products.find((p) => p.id === productId);
    if (!existing) return;
    const nextAvail = existing.available === false ? true : false;
    if (useCloud) {
      void setProductAvailabilityDoc(productId, nextAvail)
        .then(() => {
          showToast(
            nextAvail ? `${existing.nombre} activado.` : `${existing.nombre} marcado en OFF.`,
            nextAvail ? 'success' : 'warn',
          );
        })
        .catch(() => {
          showToast('No se pudo cambiar la disponibilidad.', 'danger');
        });
    } else {
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) =>
          p.id === productId ? { ...p, available: nextAvail } : p,
        ),
      }));
      showToast(
        nextAvail ? `${existing.nombre} activado.` : `${existing.nombre} marcado en OFF.`,
        nextAvail ? 'success' : 'warn',
      );
    }
  };

  const handleActivateAllProducts = (productIds: string[]) => {
    if (productIds.length === 0) return;
    const idSet = new Set(productIds);
    if (useCloud) {
      void setProductsAvailabilityBatch(productIds, true)
        .then(() => {
          showToast(productIds.length === 1 ? '1 producto activado.' : `${productIds.length} productos activados.`, 'success');
        })
        .catch(() => {
          showToast('No se pudieron activar los productos.', 'danger');
        });
    } else {
      const now = new Date().toISOString();
      setLocalState((prev) => ({
        ...prev,
        updatedAt: now,
        products: prev.products.map((p) => (idSet.has(p.id) ? { ...p, available: true } : p)),
      }));
      showToast(productIds.length === 1 ? '1 producto activado.' : `${productIds.length} productos activados.`, 'success');
    }
  };

  const handleSaveStockItem = (item: StockItem) => {
    if (useCloud) {
      void upsertStockItemDoc(item).catch(() => { showToast('No se pudo guardar el insumo.', 'danger'); });
    } else {
      setLocalStockItems((prev) => {
        const exists = prev.some((s) => s.id === item.id);
        return exists ? prev.map((s) => (s.id === item.id ? item : s)) : [item, ...prev];
      });
    }
  };

  const handleDeleteStockItem = (itemId: string) => {
    if (useCloud) {
      void deleteStockItemDoc(itemId).catch(() => { showToast('No se pudo eliminar el insumo.', 'danger'); });
    } else {
      setLocalStockItems((prev) => prev.filter((s) => s.id !== itemId));
    }
    showToast('Insumo eliminado.', 'neutral');
  };

  const handleLogWaste = (payload: {
    area: 'barra' | 'cocina' | 'empaques';
    itemName: string;
    quantity: number;
    unit: string;
    reason: string;
    note?: string;
    stockItemId?: string;
    productId?: string;
  }) => {
    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = getBusinessDayKey(now, settings.shiftCutoffHour);

    let valueUsd = 0;
    if (payload.productId) {
      const prod = products.find((p) => p.id === payload.productId);
      if (prod) {
        valueUsd = round2(prod.precioUsd * payload.quantity);
        handleAdjustStock(prod.id, -payload.quantity);
      }
    } else if (payload.stockItemId) {
      const st = stockItems.find((s) => s.id === payload.stockItemId);
      if (st) {
        handleSaveStockItem({
          ...st,
          stock: Math.max(0, st.stock - payload.quantity),
          updatedAt: nowIso,
        });
      }
    }

    const log: WasteLog = {
      id: generateId('waste'),
      dayKey,
      area: payload.area,
      source: 'interno',
      itemName: payload.itemName,
      quantity: payload.quantity,
      unit: payload.unit,
      reason: payload.reason,
      note: payload.note,
      valueUsd,
      reportedByUid: actorUid,
      reportedByName: actorName,
      createdAt: nowIso,
    };

    if (useCloud) {
      void saveWasteLogDoc(log).catch(() => { showToast('No se pudo registrar la merma.', 'danger'); });
    } else {
      setLocalWasteLogs((prev) => [log, ...prev]);
    }
    showToast(`Merma registrada: ${payload.quantity} ${payload.itemName}.`, 'warn');
  };

  const handleLogInternalConsumption = (payload: {
    category: InternalConsumptionCategory;
    itemName: string;
    quantity: number;
    note?: string;
    stockItemId?: string;
    productId?: string;
  }) => {
    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = getBusinessDayKey(now, settings.shiftCutoffHour);

    let valueUsd = 0;
    if (payload.productId) {
      const prod = products.find((p) => p.id === payload.productId);
      if (prod) {
        valueUsd = round2(prod.precioUsd * payload.quantity);
        handleAdjustStock(prod.id, -payload.quantity);
      }
    } else if (payload.stockItemId) {
      const st = stockItems.find((s) => s.id === payload.stockItemId);
      if (st) {
        handleSaveStockItem({
          ...st,
          stock: Math.max(0, st.stock - payload.quantity),
          updatedAt: nowIso,
        });
      }
    }

    const record: InternalConsumption = {
      id: generateId('cons'),
      dayKey,
      category: payload.category,
      itemName: payload.itemName,
      quantity: payload.quantity,
      note: payload.note,
      valueUsd,
      recordedByUid: actorUid,
      recordedByName: actorName,
      createdAt: nowIso,
    };

    if (useCloud) {
      void saveInternalConsumptionDoc(record).catch(() => { showToast('No se pudo guardar el consumo interno.', 'danger'); });
    } else {
      setLocalInternalConsumption((prev) => [record, ...prev]);
    }
    showToast(`Consumo interno registrado: ${payload.itemName}.`, 'success');
  };

  // --- Boss Inbox ---
  const handleSendBossRequest = (payload: {
    fromArea: InboxArea;
    title: string;
    note?: string;
    urgency: 'normal' | 'urgente';
  }) => {
    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = getBusinessDayKey(now, settings.shiftCutoffHour);
    const item: BossInboxItem = {
      id: generateId('req'),
      dayKey,
      fromUid: actorUid,
      fromName: actorName,
      fromArea: payload.fromArea,
      title: payload.title,
      note: payload.note,
      urgency: payload.urgency,
      status: 'open',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (useCloud) {
      void saveBossInboxItemDoc(item).catch(() => { showToast('No se pudo enviar la solicitud.', 'danger'); });
    } else {
      setLocalBossInbox((prev) => [item, ...prev]);
    }
    showToast('Solicitud enviada a la bandeja del Jefe.', 'success');
  };

  const handleUpdateBossInboxStatus = (item: BossInboxItem, status: InboxStatus) => {
    if (useCloud) {
      void updateBossInboxStatusDoc(item, status).catch(() => { showToast('No se pudo actualizar la solicitud.', 'danger'); });
    } else {
      const nowIso = new Date().toISOString();
      setLocalBossInbox((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, status, updatedAt: nowIso } : i)),
      );
    }
  };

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
      const count = await setOperationalStaffOffShift(cloud.teamUsers);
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

  // --- Auth Gate (blocks unauthenticated / pending / off-shift / revoked users before rendering any business data) ---
  if (!localFallbackMode) {
    if (authLoading || (firebaseUser && profileLoading)) {
      return (
        <AuthGateView
          mode="loading"
          onSignInGoogle={handleSignInGoogle}
          onSignOut={handleSignOutClean}
          onContinueLocal={() => setLocalFallbackMode(true)}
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
          onSignOut={handleSignOutClean}
          onContinueLocal={() => setLocalFallbackMode(true)}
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
          onSignOut={handleSignOutClean}
          onRetryProfile={retryProfile}
          onContinueLocal={() => setLocalFallbackMode(true)}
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
          onSignOut={handleSignOutClean}
          onContinueLocal={() => setLocalFallbackMode(true)}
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
          onSignOut={handleSignOutClean}
          onContinueLocal={() => setLocalFallbackMode(true)}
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
          onSignOut={handleSignOutClean}
          onContinueLocal={() => setLocalFallbackMode(true)}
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
            onClick={handleSignOutClean}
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
          <div className="brand-mark" aria-hidden="true">
            <IconClipboard size={19} />
          </div>
          <div className="brand-text">
            <h1 className="brand-title">{settings.businessName}</h1>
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

          <button
            type="button"
            id="btn-boss-inbox"
            className="header-icon-btn"
            onClick={() => setInboxSheetOpen(true)}
            aria-label={permissions.canViewBossInbox ? 'Bandeja del Jefe' : 'Pedir al Jefe'}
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
            openTabs={openTabs}
            closedTabs={closedTabs}
            bcvRate={settings.bcvRate}
            paymentChannels={settings.paymentChannels}
            canCharge={permissions.canCharge}
            amountVisibility={amountVisibility}
            onChangeAmountVisibility={setAmountVisibility}
            onOpenTabInComanda={handleOpenTabInComanda}
            onCreateTabAndOpen={handleCreateTabAndOpen}
            onOpenDetailedSale={() => setDetailedSheetOpen(true)}
            onNotify={showToast}
            onSettleDebt={handleSettleDebt}
            canEditClosedPayment={permissions.isAdmin}
            onUpdateClosedTabPayments={handleUpdateClosedTabPayments}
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
              openTabs={openTabs}
              activeTabId={activeTab?.id ?? null}
              bcvRate={settings.bcvRate}
              paymentChannels={settings.paymentChannels}
              canCharge={permissions.canCharge}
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
              onSplitTabItems={handleSplitTabItems}
              onCloseTabPaid={handleCloseTabPaid}
              onCloseTabAsDebt={handleCloseTabAsDebt}
              onPartialPayTab={handlePartialPayTab}
            />
          )}

          {resolvedNav === 'colas' && (
            <StationQueueView
              openTabs={openTabs}
              canCocina={permissions.canCocinero}
              canBarra={permissions.canBartender}
              alertsMuted={alertsMutedState}
              onToggleMute={handleToggleAlertsMute}
              onUpdateItemStatus={handleUpdateItemPrepStatus}
              onCancelPendingItem={handleCancelPendingItem}
              onReportItemWaste={handleReportItemWaste}
            />
          )}

          {resolvedNav === 'inventario' && (
            <StockHubView
              permissions={permissions}
              products={products}
              stockItems={stockItems}
              bcvRate={settings.bcvRate}
              onAddProduct={handleAddProduct}
              onUpdateProduct={handleUpdateProduct}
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
          <span className="sidebar-brand-label">COMANDA LOCAL</span>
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
        inboxItems={bossInbox}
        products={products}
        stockItems={stockItems}
        defaultArea={defaultInboxArea}
        onClose={() => setInboxSheetOpen(false)}
        onToggleMute={handleToggleAlertsMute}
        onSendRequest={handleSendBossRequest}
        onUpdateStatus={handleUpdateBossInboxStatus}
      />

      {/* Fast Product Availability ON/OFF Sheet (Caja, Comanda, Cocina, Barra) */}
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
