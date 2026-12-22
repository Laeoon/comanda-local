import type { NavTab } from '../types.ts';

export interface HistoryLike {
  readonly state: unknown;
  pushState(data: unknown, unused: string, url?: string | URL | null): void;
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
  go(delta?: number): void;
}

export interface WindowLike {
  readonly history: HistoryLike;
  addEventListener(type: 'popstate', listener: (event: PopStateEvent) => void): void;
  removeEventListener(type: 'popstate', listener: (event: PopStateEvent) => void): void;
  setTimeout(handler: () => void, timeout?: number): number;
  clearTimeout(id: number): void;
}

type ComandaHistoryState =
  | { __comanda: 'exit-guard' }
  | { __comanda: 'nav'; nav: NavTab; depth: number }
  | { __comanda: 'overlay'; token: number; id: string };

interface OverlayEntry {
  token: number;
  id: string;
  onDismiss: () => void;
  dismissedByPop: boolean;
}

function isComandaState(value: unknown): value is ComandaHistoryState {
  if (!value || typeof value !== 'object') return false;
  const tag = (value as { __comanda?: unknown }).__comanda;
  return tag === 'exit-guard' || tag === 'nav' || tag === 'overlay';
}

export interface BackNavCallbacks {
  onNavChange: (nav: NavTab) => void;
  onExitHint: () => void;
}

export interface BackNavControllerOptions {
  exitGuardWindowMs?: number;
  scheduleMicrotask?: (fn: () => void) => void;
}

/**
 * Coordinates mobile/PWA hardware Back button navigation across:
 * 1) LIFO modal/sheet overlays (closed first on Back)
 * 2) Primary screen tabs (Mesas, Comanda, Inventario, Caja, Ajustes)
 * 3) Double-back exit guard at root (Mesas)
 */
export class BackNavigationController {
  private readonly win: WindowLike;
  private readonly exitGuardWindowMs: number;
  private readonly scheduleMicrotask: (fn: () => void) => void;

  private initialized = false;
  private callbacks: BackNavCallbacks | null = null;
  private navStack: NavTab[] = ['mesas'];
  private overlays: OverlayEntry[] = [];
  private nextOverlayToken = 1;

  private pendingBackSteps = 0;
  private flushScheduled = false;
  private ignoredPopCount = 0;

  private atExitGuard = false;
  private exitRearmTimer: number | null = null;

  constructor(win: WindowLike, options: BackNavControllerOptions = {}) {
    this.win = win;
    this.exitGuardWindowMs = options.exitGuardWindowMs ?? 2000;
    this.scheduleMicrotask = options.scheduleMicrotask ?? ((fn) => queueMicrotask(fn));
  }

  private readonly handlePopState = (event: PopStateEvent): void => {
    if (this.ignoredPopCount > 0) {
      this.ignoredPopCount -= 1;
      return;
    }

    // 1. Dismiss topmost open overlay/sheet first
    if (this.overlays.length > 0) {
      const top = this.overlays.pop()!;
      top.dismissedByPop = true;
      top.onDismiss();
      return;
    }

    const state = event.state ?? this.win.history.state;

    // 2. Root exit guard: first Back warns user; second Back within window exits PWA naturally
    if (isComandaState(state) && state.__comanda === 'exit-guard') {
      this.navStack = ['mesas'];
      this.atExitGuard = true;
      this.callbacks?.onNavChange('mesas');
      this.callbacks?.onExitHint();
      this.clearExitTimer();
      this.exitRearmTimer = this.win.setTimeout(() => {
        this.exitRearmTimer = null;
        if (this.atExitGuard) {
          this.atExitGuard = false;
          this.win.history.pushState(
            { __comanda: 'nav', nav: 'mesas', depth: 1 } satisfies ComandaHistoryState,
            '',
          );
        }
      }, this.exitGuardWindowMs);
      return;
    }

    // 3. Navigate back to a recorded screen tab
    if (isComandaState(state) && state.__comanda === 'nav') {
      this.atExitGuard = false;
      this.clearExitTimer();
      const targetDepth = Math.max(1, state.depth);
      if (targetDepth < this.navStack.length) {
        this.navStack = this.navStack.slice(0, targetDepth);
        this.navStack[this.navStack.length - 1] = state.nav;
      } else if (this.navStack[this.navStack.length - 1] !== state.nav) {
        this.navStack = [...this.navStack, state.nav];
      }
      this.callbacks?.onNavChange(state.nav);
    }
  };

  init(initialNav: NavTab, callbacks: BackNavCallbacks): () => void {
    this.callbacks = callbacks;

    if (!this.initialized) {
      this.initialized = true;
      this.navStack = [initialNav];
      this.atExitGuard = false;
      this.win.history.replaceState({ __comanda: 'exit-guard' } satisfies ComandaHistoryState, '');
      this.win.history.pushState(
        { __comanda: 'nav', nav: initialNav, depth: 1 } satisfies ComandaHistoryState,
        '',
      );
      this.win.addEventListener('popstate', this.handlePopState);
    }

    return () => {
      // Keep initialized history across React StrictMode remounts while updating listeners cleanly
      this.clearExitTimer();
    };
  }

  destroy(): void {
    if (!this.initialized) return;
    this.win.removeEventListener('popstate', this.handlePopState);
    this.clearExitTimer();
    this.initialized = false;
    this.callbacks = null;
    this.overlays = [];
    this.pendingBackSteps = 0;
    this.ignoredPopCount = 0;
    this.atExitGuard = false;
  }

  private clearExitTimer(): void {
    if (this.exitRearmTimer !== null) {
      this.win.clearTimeout(this.exitRearmTimer);
      this.exitRearmTimer = null;
    }
  }

  private ensureOffExitGuard(): void {
    if (!this.atExitGuard) return;
    this.clearExitTimer();
    this.atExitGuard = false;
    const rootNav = this.navStack[0] ?? 'mesas';
    this.win.history.pushState(
      { __comanda: 'nav', nav: rootNav, depth: 1 } satisfies ComandaHistoryState,
      '',
    );
  }

  private pushOrReplace(state: ComandaHistoryState): void {
    if (this.pendingBackSteps > 0) {
      // Absorb a queued overlay rollback so UI-close + push never race asynchronously
      this.pendingBackSteps -= 1;
      this.win.history.replaceState(state, '');
      return;
    }
    this.win.history.pushState(state, '');
  }

  private queueRollback(steps: number): void {
    if (steps <= 0) return;
    this.pendingBackSteps += steps;
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    this.scheduleMicrotask(() => {
      this.flushScheduled = false;
      const toRollBack = this.pendingBackSteps;
      this.pendingBackSteps = 0;
      if (toRollBack > 0) {
        this.ignoredPopCount += 1;
        this.win.history.go(-toRollBack);
      }
    });
  }

  /**
   * Synchronizes a UI-initiated tab change with browser history.
   * Returning to root ('mesas') collapses history back to depth 1 so Back from Mesas
   * never bounces back into previously visited tabs.
   */
  syncNav(nextNav: NavTab): void {
    if (!this.initialized) return;
    const current = this.navStack[this.navStack.length - 1];
    if (current === nextNav) {
      if (this.atExitGuard) {
        this.ensureOffExitGuard();
      }
      return;
    }

    this.ensureOffExitGuard();

    if (nextNav === 'mesas' && this.navStack.length > 1) {
      const stepsToRoot = this.navStack.length - 1;
      this.navStack = ['mesas'];
      this.queueRollback(stepsToRoot);
      return;
    }

    // Avoid unbounded stack growth on long shifts
    if (this.navStack.length >= 16) {
      this.navStack = [...this.navStack.slice(0, 15), nextNav];
      this.win.history.replaceState(
        { __comanda: 'nav', nav: nextNav, depth: this.navStack.length } satisfies ComandaHistoryState,
        '',
      );
      return;
    }

    this.navStack = [...this.navStack, nextNav];
    this.pushOrReplace({
      __comanda: 'nav',
      nav: nextNav,
      depth: this.navStack.length,
    });
  }

  /**
   * Registers an open modal/sheet/sub-step in the LIFO back stack.
   * Returns a cleanup function that rolls back history if the overlay was closed via UI.
   */
  pushOverlay(id: string, onDismiss: () => void): () => void {
    if (!this.initialized) {
      return () => undefined;
    }

    this.ensureOffExitGuard();

    const token = this.nextOverlayToken++;
    const entry: OverlayEntry = {
      token,
      id,
      onDismiss,
      dismissedByPop: false,
    };
    this.overlays.push(entry);
    this.pushOrReplace({
      __comanda: 'overlay',
      token,
      id,
    });

    let released = false;
    return () => {
      if (released) return;
      released = true;

      if (entry.dismissedByPop) {
        return;
      }

      const idx = this.overlays.indexOf(entry);
      if (idx !== -1) {
        this.overlays.splice(idx, 1);
      }
      this.queueRollback(1);
    };
  }

  getActiveNav(): NavTab {
    return this.navStack[this.navStack.length - 1] ?? 'mesas';
  }

  getOverlayCount(): number {
    return this.overlays.length;
  }

  isAtExitGuard(): boolean {
    return this.atExitGuard;
  }
}

let sharedController: BackNavigationController | null = null;

export function getBackNavigationController(): BackNavigationController | null {
  if (typeof window === 'undefined' || typeof window.history === 'undefined') {
    return null;
  }
  if (!sharedController) {
    sharedController = new BackNavigationController(window);
  }
  return sharedController;
}

export function pushBackOverlay(id: string, onDismiss: () => void): () => void {
  const controller = getBackNavigationController();
  if (!controller) return () => undefined;
  return controller.pushOverlay(id, onDismiss);
}
