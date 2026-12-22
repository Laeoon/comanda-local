import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BcvRateSheet } from './components/BcvRateSheet';
import { DetailedSaleSheet } from './components/DetailedSaleSheet';
import {
  IconBox,
  IconCash,
  IconClipboard,
  IconGrid,
  IconSettings,
} from './components/Icons';
import { createDefaultMenuProducts } from './data/menuCatalog.ts';
import {
  createEmptyState,
  createSeedState,
  loadState,
  saveState,
  serializeBackup,
} from './data/storage.ts';
import type {
  AppSettings,
  AppState,
  ClosedTab,
  NavTab,
  OpenTab,
  PaymentAllocation,
  PaymentChannelId,
  Product,
  ShiftCashFund,
  TabItem,
} from './types.ts';
import { getBackNavigationController } from './utils/backNavigation.ts';
import {
  formatRate,
  formatUsd,
  generateId,
  getBusinessDayKey,
  getLocalDayKey,
  normalizeText,
  round2,
  usdToBs,
} from './utils/format.ts';
import { AjustesView } from './views/AjustesView';
import { CajaView } from './views/CajaView';
import { ComandaView } from './views/ComandaView';
import { InventarioView } from './views/InventarioView';
import { MesasView } from './views/MesasView';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface ToastState {
  message: string;
  tone: 'success' | 'warn' | 'danger' | 'neutral';
  undoAction?: () => void;
}

export default function App() {
  const [state, setState] = useState<AppState>(() => loadState());
  const [activeNav, setActiveNav] = useState<NavTab>('mesas');
  const [bcvSheetOpen, setBcvSheetOpen] = useState(false);
  const [detailedSheetOpen, setDetailedSheetOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [applyUpdateFn, setApplyUpdateFn] = useState<(() => void) | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const activeNavRef = useRef<NavTab>('mesas');
  const navFromPopRef = useRef(false);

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

  useEffect(() => {
    activeNavRef.current = activeNav;
  }, [activeNav]);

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
    getBackNavigationController()?.syncNav(activeNav);
  }, [activeNav]);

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

  // Sync Caribe 1978 theme attribute & mobile browser theme-color
  useEffect(() => {
    document.documentElement.dataset.theme = state.settings.theme;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        state.settings.theme === 'caribe_light' ? '#efece3' : '#091412',
      );
    }
  }, [state.settings.theme]);

  // Persist every state change to versioned localStorage (v2)
  useEffect(() => {
    const ok = saveState(state);
    if (!ok) {
      const id = window.setTimeout(() => {
        showToast('Memoria llena: exporta un respaldo.', 'danger');
      }, 0);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [state, showToast]);

  // Listen for PWA installability prompt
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
    () => state.products.filter((p) => p.stock <= p.stockMinimo).length,
    [state.products],
  );
  const outStockCount = useMemo(
    () => state.products.filter((p) => p.stock === 0).length,
    [state.products],
  );
  const openDebtCount = useMemo(
    () => state.closedTabs.filter((t) => t.status === 'debt').length,
    [state.closedTabs],
  );

  const activeTab = useMemo(
    () => state.openTabs.find((t) => t.id === state.activeTabId) ?? state.openTabs[0] ?? null,
    [state.openTabs, state.activeTabId],
  );
  const hasDraftTray =
    activeNav === 'comanda' && Boolean(activeTab?.draftItems && activeTab.draftItems.length > 0);
  const hasStickyCheckoutBar =
    activeNav === 'comanda' &&
    !hasDraftTray &&
    Boolean(activeTab && activeTab.items.length > 0);

  const [clockNow, setClockNow] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setClockNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const currentShiftDayKey = useMemo(
    () => getBusinessDayKey(new Date(clockNow), state.settings.shiftCutoffHour),
    [clockNow, state.settings.shiftCutoffHour],
  );

  // --- Settings & BCV Rate ---
  const handleSaveBcvRate = (newRate: number) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      settings: {
        ...prev.settings,
        bcvRate: round2(newRate),
        bcvUpdatedAt: now,
      },
    }));
    showToast(`Tasa BCV actualizada a ${formatRate(newRate)} Bs/$`, 'success');
  };

  const handleUpdateSettings = (partial: Partial<AppSettings>, toastMessage?: string) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      settings: {
        ...prev.settings,
        ...partial,
      },
    }));
    if (toastMessage) {
      showToast(toastMessage, 'success');
    }
  };

  const handleUpdateTodayCashFund = (dayKey: string, fund: ShiftCashFund) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      cashFundsByDay: {
        ...prev.cashFundsByDay,
        [dayKey]: {
          usd: round2(Math.max(0, fund.usd)),
          bs: round2(Math.max(0, fund.bs)),
        },
      },
    }));
  };

  // --- Tabs / Comandas ---
  const handleSelectTab = (tabId: string) => {
    setState((prev) => ({ ...prev, activeTabId: tabId }));
  };

  const handleCreateTab = (name: string) => {
    const now = new Date().toISOString();
    const isDetallado = normalizeText(name).startsWith('detallado');
    const newTab: OpenTab = {
      id: generateId('tab'),
      nombre: name,
      ...(isDetallado ? { kind: 'detallado' as const } : {}),
      createdAt: now,
      updatedAt: now,
      items: [],
    };
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      openTabs: [...prev.openTabs, newTab],
      activeTabId: newTab.id,
    }));
    showToast(`Cuenta "${name}" creada.`, 'success');
  };

  const handleRenameTab = (tabId: string, newName: string) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      openTabs: prev.openTabs.map((t) =>
        t.id === tabId ? { ...t, nombre: newName, updatedAt: now } : t,
      ),
    }));
    showToast(`Cuenta renombrada a "${newName}".`, 'success');
  };

  const handleDeleteTab = (tabId: string) => {
    const prevOpenTabs = state.openTabs;
    const prevActiveId = state.activeTabId;
    const now = new Date().toISOString();
    setState((prev) => {
      const remaining = prev.openTabs.filter((t) => t.id !== tabId);
      const nextActive =
        prev.activeTabId === tabId ? (remaining[0]?.id ?? null) : prev.activeTabId;
      return {
        ...prev,
        updatedAt: now,
        openTabs: remaining,
        activeTabId: nextActive,
      };
    });
    showToast('Cuenta cancelada.', 'neutral', () => {
      setState((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        openTabs: prevOpenTabs,
        activeTabId: prevActiveId,
      }));
      showToast('Cuenta restaurada.', 'success');
    });
  };

  const handleAddProductToDraft = (product: Product) => {
    const now = new Date().toISOString();
    let exceeded = false;

    setState((prev) => {
      let openTabs = prev.openTabs;
      let targetTabId =
        prev.activeTabId && prev.openTabs.some((t) => t.id === prev.activeTabId)
          ? prev.activeTabId
          : (prev.openTabs[0]?.id ?? null);

      if (!targetTabId) {
        const autoTab: OpenTab = {
          id: generateId('tab'),
          nombre: 'Mesa 1',
          createdAt: now,
          updatedAt: now,
          items: [],
          draftItems: [],
        };
        openTabs = [autoTab];
        targetTabId = autoTab.id;
      }

      const nextTabs = openTabs.map((tab) => {
        if (tab.id !== targetTabId) return tab;
        const currentDraft = tab.draftItems ?? [];
        const existingDraft = currentDraft.find((i) => i.productId === product.id);
        const existingConfirmed = tab.items.find((i) => i.productId === product.id);
        const nextDraftQty = (existingDraft?.cantidad ?? 0) + 1;
        const combinedQty = (existingConfirmed?.cantidad ?? 0) + nextDraftQty;
        if (combinedQty > product.stock) {
          exceeded = true;
        }
        const nextDraft = existingDraft
          ? currentDraft.map((i) =>
              i.productId === product.id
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
              },
            ];
        return { ...tab, updatedAt: now, draftItems: nextDraft };
      });

      return {
        ...prev,
        updatedAt: now,
        openTabs: nextTabs,
        activeTabId: targetTabId,
      };
    });

    if (exceeded) {
      showToast(`Supera stock (${product.stock} disp.)`, 'warn');
    }
  };

  const handleOpenTabInComanda = (tabId: string) => {
    setState((prev) => ({ ...prev, activeTabId: tabId }));
    setActiveNav('comanda');
  };

  const handleCreateTabAndOpen = (name: string) => {
    handleCreateTab(name);
    setActiveNav('comanda');
  };

  const handleUpdateDraftQty = (tabId: string, productId: string, delta: number) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      openTabs: prev.openTabs.map((tab) => {
        if (tab.id !== tabId) return tab;
        const nextDraft = (tab.draftItems ?? [])
          .map((item) =>
            item.productId === productId
              ? { ...item, cantidad: item.cantidad + delta }
              : item,
          )
          .filter((item) => item.cantidad > 0);
        return {
          ...tab,
          updatedAt: now,
          draftItems: nextDraft.length > 0 ? nextDraft : undefined,
        };
      }),
    }));
  };

  const handleDiscardDraft = (tabId: string) => {
    const prevOpenTabs = state.openTabs;
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      openTabs: prev.openTabs.map((tab) =>
        tab.id === tabId ? { ...tab, updatedAt: now, draftItems: undefined } : tab,
      ),
    }));
    showToast('Ronda descartada.', 'neutral', () => {
      setState((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        openTabs: prevOpenTabs,
      }));
      showToast('Ronda restaurada.', 'success');
    });
  };

  const handleRepeatLastRound = (tabId: string) => {
    const now = new Date().toISOString();
    const target = state.openTabs.find((t) => t.id === tabId);
    const lastRound = target?.lastRoundItems ?? [];
    if (!target || lastRound.length === 0) return;

    const productMap = new Map(state.products.map((p) => [p.id, p]));
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      openTabs: prev.openTabs.map((tab) => {
        if (tab.id !== tabId) return tab;
        const mergedDraft = [...(tab.draftItems ?? [])];
        for (const rItem of lastRound) {
          const live = productMap.get(rItem.productId);
          const freshName = live ? live.nombre : rItem.nombre;
          const freshPrice = live ? live.precioUsd : rItem.precioUsd;
          const idx = mergedDraft.findIndex((i) => i.productId === rItem.productId);
          if (idx >= 0) {
            mergedDraft[idx] = {
              ...mergedDraft[idx],
              nombre: freshName,
              precioUsd: freshPrice,
              cantidad: mergedDraft[idx].cantidad + rItem.cantidad,
            };
          } else {
            mergedDraft.push({
              ...rItem,
              nombre: freshName,
              precioUsd: freshPrice,
            });
          }
        }
        return { ...tab, updatedAt: now, draftItems: mergedDraft };
      }),
    }));
  };

  const handleCommitDraftRound = (tabId: string) => {
    const prevOpenTabs = state.openTabs;
    const prevProducts = state.products;
    const target = state.openTabs.find((t) => t.id === tabId);
    const draft = target?.draftItems ?? [];
    if (!target || draft.length === 0) return;

    const now = new Date().toISOString();
    const addedUnits = draft.reduce((sum, item) => sum + item.cantidad, 0);
    const usageBump = new Map<string, number>();
    for (const item of draft) {
      usageBump.set(item.productId, (usageBump.get(item.productId) ?? 0) + item.cantidad);
    }

    setState((prev) => {
      const nextTabs = prev.openTabs.map((tab) => {
        if (tab.id !== tabId) return tab;
        const merged = [...tab.items];
        for (const dItem of draft) {
          const idx = merged.findIndex((i) => i.productId === dItem.productId);
          if (idx >= 0) {
            merged[idx] = {
              ...merged[idx],
              nombre: dItem.nombre,
              precioUsd: dItem.precioUsd,
              cantidad: merged[idx].cantidad + dItem.cantidad,
            };
          } else {
            merged.push({ ...dItem });
          }
        }
        return {
          ...tab,
          updatedAt: now,
          items: merged,
          draftItems: undefined,
          lastRoundItems: draft.map((d) => ({ ...d })),
        };
      });

      const nextProducts = prev.products.map((p) => {
        const inc = usageBump.get(p.id);
        return inc ? { ...p, usageCount: p.usageCount + inc } : p;
      });

      return {
        ...prev,
        updatedAt: now,
        products: nextProducts,
        openTabs: nextTabs,
      };
    });

    if (addedUnits > 0) {
      showToast(`Ronda confirmada (+${addedUnits} uds).`, 'success', () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          openTabs: prevOpenTabs,
          products: prevProducts,
        }));
        showToast('Ronda deshecha.', 'neutral');
      });
    }
  };

  const handleSetConfirmedItemQty = (tabId: string, productId: string, nextQty: number) => {
    const prevOpenTabs = state.openTabs;
    const now = new Date().toISOString();
    const safeQty = Math.max(0, Math.floor(nextQty));
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      openTabs: prev.openTabs.map((tab) => {
        if (tab.id !== tabId) return tab;
        const nextItems =
          safeQty === 0
            ? tab.items.filter((i) => i.productId !== productId)
            : tab.items.map((i) =>
                i.productId === productId ? { ...i, cantidad: safeQty } : i,
              );
        return { ...tab, updatedAt: now, items: nextItems };
      }),
    }));
    showToast(
      safeQty === 0 ? 'Producto quitado.' : 'Cantidad actualizada.',
      'success',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          openTabs: prevOpenTabs,
        }));
        showToast('Cambio deshecho.', 'neutral');
      },
    );
  };

  const handleSplitTabItems = (
    fromTabId: string,
    moves: ReadonlyArray<{ productId: string; quantity: number }>,
    target: { kind: 'existing'; tabId: string } | { kind: 'new'; name: string },
  ) => {
    const prevOpenTabs = state.openTabs;
    const now = new Date().toISOString();
    const moveMap = new Map<string, number>();
    for (const m of moves) {
      const q = Math.max(0, Math.floor(m.quantity));
      if (q > 0) {
        moveMap.set(m.productId, (moveMap.get(m.productId) ?? 0) + q);
      }
    }
    if (moveMap.size === 0) return;

    const sourceTab = state.openTabs.find((t) => t.id === fromTabId);
    if (!sourceTab) return;

    let totalMoved = 0;
    const movedItems: OpenTab['items'] = [];
    const nextSourceItems: OpenTab['items'] = [];

    for (const item of sourceTab.items) {
      const req = moveMap.get(item.productId) ?? 0;
      const actual = Math.min(req, item.cantidad);
      if (actual > 0) {
        movedItems.push({ ...item, cantidad: actual });
        totalMoved += actual;
      }
      const remaining = item.cantidad - actual;
      if (remaining > 0) {
        nextSourceItems.push({ ...item, cantidad: remaining });
      }
    }

    if (movedItems.length === 0) return;

    const destinationLabel =
      target.kind === 'existing'
        ? (state.openTabs.find((t) => t.id === target.tabId)?.nombre ?? '')
        : target.name.trim() || 'Cuenta separada';

    setState((prev) => {
      let nextTabs = prev.openTabs.map((tab) =>
        tab.id === fromTabId ? { ...tab, updatedAt: now, items: nextSourceItems } : tab,
      );

      if (target.kind === 'existing') {
        nextTabs = nextTabs.map((tab) => {
          if (tab.id !== target.tabId) return tab;
          const merged = [...tab.items];
          for (const mItem of movedItems) {
            const idx = merged.findIndex((i) => i.productId === mItem.productId);
            if (idx >= 0) {
              merged[idx] = {
                ...merged[idx],
                cantidad: merged[idx].cantidad + mItem.cantidad,
              };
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
          createdAt: now,
          updatedAt: now,
          items: movedItems,
        };
        nextTabs = [...nextTabs, createdTab];
      }

      return {
        ...prev,
        updatedAt: now,
        openTabs: nextTabs,
      };
    });

    if (destinationLabel && totalMoved > 0) {
      showToast(`Movidas ${totalMoved} uds a ${destinationLabel}.`, 'success', () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          openTabs: prevOpenTabs,
        }));
        showToast('Separación deshecha.', 'neutral');
      });
    }
  };

  // Shared helper to freeze BCV snapshot and deduct inventory ONLY on closing (paid or debt)
  const closeTabInternal = (
    tabId: string,
    payload:
      | {
          status: 'paid';
          payments: PaymentAllocation[];
          tipUsd: number;
          tipBs: number;
          tipChannelId?: PaymentChannelId;
        }
      | {
          status: 'debt';
          debtNote: string;
        },
  ) => {
    const now = new Date();
    const nowIso = now.toISOString();

    let feedback = '';

    setState((prev) => {
      const tab = prev.openTabs.find((t) => t.id === tabId);
      if (!tab || tab.items.length === 0) return prev;

      const dayKey = getBusinessDayKey(now, prev.settings.shiftCutoffHour);
      const rateSnapshot = prev.settings.bcvRate;
      const productMap = new Map(prev.products.map((p) => [p.id, p]));

      const closedItems = tab.items.map((item) => {
        const liveProduct = productMap.get(item.productId);
        const unitUsd = liveProduct ? liveProduct.precioUsd : item.precioUsd;
        const nombre = liveProduct ? liveProduct.nombre : item.nombre;
        const subtotalUsd = round2(unitUsd * item.cantidad);
        const subtotalBs = usdToBs(subtotalUsd, rateSnapshot);
        return {
          productId: item.productId,
          nombre,
          cantidad: item.cantidad,
          precioUnitarioUsd: unitUsd,
          subtotalUsd,
          subtotalBs,
        };
      });

      const totalUsd = round2(closedItems.reduce((sum, i) => sum + i.subtotalUsd, 0));
      const totalBs = usdToBs(totalUsd, rateSnapshot);

      const inheritedKind =
        tab.kind === 'detallado' || normalizeText(tab.nombre).startsWith('detallado')
          ? ('detallado' as const)
          : undefined;

      const closedRecord: ClosedTab =
        payload.status === 'debt'
          ? {
              id: generateId('debt'),
              nombre: tab.nombre,
              ...(inheritedKind ? { kind: inheritedKind } : {}),
              closedAt: nowIso,
              dayKey,
              bcvRateSnapshot: rateSnapshot,
              status: 'debt',
              payments: [],
              tipUsd: 0,
              tipBs: 0,
              debtNote: payload.debtNote || undefined,
              totalUsd,
              totalBs,
              items: closedItems,
            }
          : {
              id: generateId('sale'),
              nombre: tab.nombre,
              ...(inheritedKind ? { kind: inheritedKind } : {}),
              closedAt: nowIso,
              dayKey,
              bcvRateSnapshot: rateSnapshot,
              status: 'paid',
              payments: payload.payments,
              tipUsd: round2(payload.tipUsd),
              tipBs: round2(payload.tipBs),
              tipChannelId: payload.tipChannelId,
              totalUsd,
              totalBs,
              items: closedItems,
            };

      // Deduct stock ONLY on closing (paid or debt)
      const soldQuantities = new Map<string, number>();
      for (const item of tab.items) {
        soldQuantities.set(
          item.productId,
          (soldQuantities.get(item.productId) ?? 0) + item.cantidad,
        );
      }

      const nextProducts = prev.products.map((p) => {
        const sold = soldQuantities.get(p.id);
        if (!sold) return p;
        return {
          ...p,
          stock: Math.max(0, p.stock - sold),
        };
      });

      const remainingOpenTabs = prev.openTabs.filter((t) => t.id !== tabId);
      const nextActiveTabId = remainingOpenTabs[0]?.id ?? null;

      feedback =
        payload.status === 'debt'
          ? `Deuda registrada: ${tab.nombre} (${formatUsd(totalUsd)})`
          : `Cobrada ${tab.nombre}: ${formatUsd(totalUsd)}`;

      return {
        ...prev,
        updatedAt: nowIso,
        products: nextProducts,
        openTabs: remainingOpenTabs,
        closedTabs: [closedRecord, ...prev.closedTabs],
        activeTabId: nextActiveTabId,
      };
    });

    if (feedback) {
      showToast(feedback, payload.status === 'debt' ? 'warn' : 'success');
    }
  };

  const handleCloseTabPaid = (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
  ) => {
    closeTabInternal(tabId, { status: 'paid', payments, tipUsd, tipBs, tipChannelId });
  };

  const handleCloseTabAsDebt = (tabId: string, debtNote: string) => {
    closeTabInternal(tabId, { status: 'debt', debtNote });
  };

  // Immediate walk-up sale ("Detallado"): deducts stock and records paid sale right away
  const handleQuickDetailedSale = (
    items: TabItem[],
    note: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
  ) => {
    if (items.length === 0) return;
    const prevProducts = state.products;
    const prevClosedTabs = state.closedTabs;

    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = getBusinessDayKey(now, state.settings.shiftCutoffHour);
    const rateSnapshot = state.settings.bcvRate;
    const productMap = new Map(state.products.map((p) => [p.id, p]));

    const closedItems = items.map((item) => {
      const liveProduct = productMap.get(item.productId);
      const unitUsd = liveProduct ? liveProduct.precioUsd : item.precioUsd;
      const nombre = liveProduct ? liveProduct.nombre : item.nombre;
      const subtotalUsd = round2(unitUsd * item.cantidad);
      const subtotalBs = usdToBs(subtotalUsd, rateSnapshot);
      return {
        productId: item.productId,
        nombre,
        cantidad: item.cantidad,
        precioUnitarioUsd: unitUsd,
        subtotalUsd,
        subtotalBs,
      };
    });

    const totalUsd = round2(closedItems.reduce((sum, i) => sum + i.subtotalUsd, 0));
    const totalBs = usdToBs(totalUsd, rateSnapshot);
    const label = note ? `Detallado · ${note}` : 'Detallado';

    const closedRecord: ClosedTab = {
      id: generateId('det'),
      nombre: label,
      kind: 'detallado',
      closedAt: nowIso,
      dayKey,
      bcvRateSnapshot: rateSnapshot,
      status: 'paid',
      payments,
      tipUsd: round2(tipUsd),
      tipBs: round2(tipBs),
      tipChannelId,
      totalUsd,
      totalBs,
      items: closedItems,
    };

    const soldQty = new Map<string, number>();
    for (const item of items) {
      soldQty.set(item.productId, (soldQty.get(item.productId) ?? 0) + item.cantidad);
    }

    setState((prev) => ({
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
      setState((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        products: prevProducts,
        closedTabs: prevClosedTabs,
      }));
      showToast('Cobro detallado deshecho.', 'neutral');
    });
  };

  // Settle an existing debt from Caja (moves amount from Deuda -> Total Cobrado)
  const handleSettleDebt = (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
  ) => {
    const nowIso = new Date().toISOString();
    let settledName = '';

    setState((prev) => ({
      ...prev,
      updatedAt: nowIso,
      closedTabs: prev.closedTabs.map((tab) => {
        if (tab.id !== tabId || tab.status !== 'debt') return tab;
        settledName = tab.nombre;
        return {
          ...tab,
          status: 'paid',
          payments,
          tipUsd: round2(tab.tipUsd + tipUsd),
          tipBs: round2(tab.tipBs + tipBs),
          tipChannelId: tipUsd > 0 ? tipChannelId : tab.tipChannelId,
          settledAt: nowIso,
        };
      }),
    }));

    if (settledName) {
      showToast(`Deuda liquidada: ${settledName}.`, 'success');
    }
  };

  // --- Inventory CRUD ---
  const handleAddProduct = (data: Omit<Product, 'id' | 'usageCount'>) => {
    const now = new Date().toISOString();
    const nextProduct: Product = {
      ...data,
      id: generateId('prod'),
      usageCount: 0,
    };
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      products: [nextProduct, ...prev.products],
    }));
    showToast(`Producto "${data.nombre}" creado.`, 'success');
  };

  const handleUpdateProduct = (id: string, data: Omit<Product, 'id' | 'usageCount'>) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      products: prev.products.map((p) => (p.id === id ? { ...p, ...data } : p)),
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
    showToast(`"${data.nombre}" actualizado.`, 'success');
  };

  const handleDeleteProduct = (id: string) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      products: prev.products.filter((p) => p.id !== id),
    }));
    showToast('Producto eliminado del inventario.', 'neutral');
  };

  const handleAdjustStock = (id: string, delta: number) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      products: prev.products.map((p) =>
        p.id === id ? { ...p, stock: Math.max(0, p.stock + delta) } : p,
      ),
    }));
  };

  const handleSetStock = (id: string, stock: number) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      products: prev.products.map((p) =>
        p.id === id ? { ...p, stock: Math.max(0, Math.floor(stock)) } : p,
      ),
    }));
  };

  // --- Cash Register Cleanup ---
  const handleClearToday = (dayKey: string) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      closedTabs: prev.closedTabs.filter((t) => t.dayKey !== dayKey),
    }));
    showToast('Cuentas de hoy eliminadas del historial.', 'neutral');
  };

  const handleClearAllHistory = () => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      closedTabs: [],
    }));
    showToast('Historial de caja limpiado.', 'neutral');
  };

  // --- Backup JSON Export / Import / Reset ---
  const handleExportBackup = () => {
    const json = serializeBackup(state);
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
    setState({
      ...nextState,
      updatedAt: new Date().toISOString(),
    });
    showToast('Respaldo importado.', 'success');
  };

  const handleLoadMenuOnly = () => {
    const now = new Date().toISOString();
    const menu = createDefaultMenuProducts();
    setState((prev) => ({
      ...prev,
      updatedAt: now,
      products: menu,
    }));
    setActiveNav('inventario');
    showToast(`Menú cargado (${menu.length} productos).`, 'success');
  };

  const handleResetDemo = () => {
    const seed = createSeedState();
    setState({
      ...seed,
      settings: {
        ...seed.settings,
        theme: state.settings.theme,
        shiftCutoffHour: state.settings.shiftCutoffHour,
      },
    });
    setActiveNav('mesas');
    showToast('Menú inicial cargado.', 'success');
  };

  const handleFactoryReset = () => {
    const clean = createEmptyState(
      state.settings.bcvRate,
      state.settings.businessName,
      state.settings.theme,
      state.settings.shiftCutoffHour,
    );
    setState(clean);
    setActiveNav('comanda');
    showToast('Datos borrados.', 'neutral');
  };

  return (
    <div className="app-shell">
      {/* Fixed Top Header with Tappable BCV Badge */}
      <header className="app-header">
        <div className="brand-block">
          <div className="brand-mark" aria-hidden="true">
            <IconClipboard size={19} />
          </div>
          <div className="brand-text">
            <h1 className="brand-title">{state.settings.businessName}</h1>
          </div>
        </div>

        <button
          type="button"
          id="header-bcv-badge"
          className="bcv-badge"
          onClick={() => setBcvSheetOpen(true)}
          aria-label={`Editar tasa BCV: Bs ${formatRate(state.settings.bcvRate)}`}
        >
          <span className="bcv-badge-label">BCV</span>
          <span className="bcv-badge-value tabular">
            Bs {formatRate(state.settings.bcvRate)}
          </span>
        </button>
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

        {activeNav === 'mesas' && (
          <MesasView
            businessName={state.settings.businessName}
            currentShiftDayKey={currentShiftDayKey}
            products={state.products}
            openTabs={state.openTabs}
            closedTabs={state.closedTabs}
            bcvRate={state.settings.bcvRate}
            paymentChannels={state.settings.paymentChannels}
            onOpenTabInComanda={handleOpenTabInComanda}
            onCreateTabAndOpen={handleCreateTabAndOpen}
            onOpenDetailedSale={() => setDetailedSheetOpen(true)}
            onNotify={showToast}
            onSettleDebt={handleSettleDebt}
          />
        )}

        {activeNav === 'comanda' && (
          <ComandaView
            businessName={state.settings.businessName}
            products={state.products}
            openTabs={state.openTabs}
            activeTabId={state.activeTabId}
            bcvRate={state.settings.bcvRate}
            paymentChannels={state.settings.paymentChannels}
            onGoToMesas={() => setActiveNav('mesas')}
            onOpenDetailedSale={() => setDetailedSheetOpen(true)}
            onNotify={showToast}
            onSelectTab={handleSelectTab}
            onCreateTab={handleCreateTab}
            onRenameTab={handleRenameTab}
            onDeleteTab={handleDeleteTab}
            onAddProductToDraft={handleAddProductToDraft}
            onUpdateDraftQty={handleUpdateDraftQty}
            onDiscardDraft={handleDiscardDraft}
            onRepeatLastRound={handleRepeatLastRound}
            onCommitDraftRound={handleCommitDraftRound}
            onSetConfirmedItemQty={handleSetConfirmedItemQty}
            onSplitTabItems={handleSplitTabItems}
            onCloseTabPaid={handleCloseTabPaid}
            onCloseTabAsDebt={handleCloseTabAsDebt}
          />
        )}

        {activeNav === 'inventario' && (
          <InventarioView
            products={state.products}
            bcvRate={state.settings.bcvRate}
            onAddProduct={handleAddProduct}
            onUpdateProduct={handleUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            onAdjustStock={handleAdjustStock}
            onSetStock={handleSetStock}
          />
        )}

        {activeNav === 'caja' && (
          <CajaView
            businessName={state.settings.businessName}
            currentBcvRate={state.settings.bcvRate}
            currentShiftDayKey={currentShiftDayKey}
            closedTabs={state.closedTabs}
            paymentChannels={state.settings.paymentChannels}
            cashFundsByDay={state.cashFundsByDay}
            defaultCashFund={state.settings.defaultCashFund}
            onUpdateTodayCashFund={handleUpdateTodayCashFund}
            onSettleDebt={handleSettleDebt}
            onExportBackup={handleExportBackup}
            onNotify={showToast}
            onClearToday={handleClearToday}
            onClearAllHistory={handleClearAllHistory}
          />
        )}

        {activeNav === 'ajustes' && (
          <AjustesView
            state={state}
            canInstallPwa={Boolean(installPrompt)}
            onInstallPwa={handleInstallPwa}
            onUpdateSettings={handleUpdateSettings}
            onExportBackup={handleExportBackup}
            onImportState={handleImportState}
            onLoadMenuOnly={handleLoadMenuOnly}
            onResetDemo={handleResetDemo}
            onFactoryReset={handleFactoryReset}
          />
        )}
      </main>

      {/* Bottom Thumb Navigation (becomes Left Sidebar on Desktop >= 960px) */}
      <nav className="bottom-nav" aria-label="Navegación principal">
        <button
          type="button"
          id="nav-mesas"
          className={`nav-item ${activeNav === 'mesas' ? 'active' : ''}`}
          onClick={() => setActiveNav('mesas')}
          aria-current={activeNav === 'mesas' ? 'page' : undefined}
        >
          <IconGrid size={20} />
          <span>Mesas</span>
          {state.openTabs.length > 0 && (
            <span
              className="nav-badge warn tabular"
              aria-label={`${state.openTabs.length} cuentas abiertas`}
            >
              {state.openTabs.length}
            </span>
          )}
        </button>

        <button
          type="button"
          id="nav-comanda"
          className={`nav-item ${activeNav === 'comanda' ? 'active' : ''}`}
          onClick={() => setActiveNav('comanda')}
          aria-current={activeNav === 'comanda' ? 'page' : undefined}
        >
          <IconClipboard size={20} />
          <span>Comanda</span>
        </button>

        <button
          type="button"
          id="nav-inventario"
          className={`nav-item ${activeNav === 'inventario' ? 'active' : ''}`}
          onClick={() => setActiveNav('inventario')}
          aria-current={activeNav === 'inventario' ? 'page' : undefined}
        >
          <IconBox size={20} />
          <span>Inventario</span>
          {lowOrOutStockCount > 0 && (
            <span
              className={`nav-badge tabular ${outStockCount === 0 ? 'warn' : ''}`}
              aria-label={`${lowOrOutStockCount} productos con stock bajo o agotado`}
            >
              {lowOrOutStockCount}
            </span>
          )}
        </button>

        <button
          type="button"
          id="nav-caja"
          className={`nav-item ${activeNav === 'caja' ? 'active' : ''}`}
          onClick={() => setActiveNav('caja')}
          aria-current={activeNav === 'caja' ? 'page' : undefined}
        >
          <IconCash size={20} />
          <span>Caja</span>
          {openDebtCount > 0 && (
            <span
              className="nav-badge warn tabular"
              aria-label={`${openDebtCount} deudas pendientes`}
            >
              {openDebtCount}
            </span>
          )}
        </button>

        <button
          type="button"
          id="nav-ajustes"
          className={`nav-item ${activeNav === 'ajustes' ? 'active' : ''}`}
          onClick={() => setActiveNav('ajustes')}
          aria-current={activeNav === 'ajustes' ? 'page' : undefined}
        >
          <IconSettings size={20} />
          <span>Ajustes</span>
        </button>
      </nav>

      {/* Quick BCV Rate Sheet (from Header Badge) */}
      <BcvRateSheet
        open={bcvSheetOpen}
        currentRate={state.settings.bcvRate}
        updatedAt={state.settings.bcvUpdatedAt}
        onClose={() => setBcvSheetOpen(false)}
        onSaveRate={handleSaveBcvRate}
      />

      {/* Quick Detailed Sale Sheet ("Detallado") */}
      <DetailedSaleSheet
        open={detailedSheetOpen}
        products={state.products}
        bcvRate={state.settings.bcvRate}
        paymentChannels={state.settings.paymentChannels}
        onClose={() => setDetailedSheetOpen(false)}
        onConfirmDetailedSale={handleQuickDetailedSale}
      />

      {/* Live Feedback Toast (bottom floating pill with optional Undo — never blocks top tabs) */}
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
