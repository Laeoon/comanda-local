import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NavTab } from '../src/types.ts';
import {
  BackNavigationController,
  type HistoryLike,
  type WindowLike,
} from '../src/utils/backNavigation.ts';

function createMockWindow() {
  const stack: unknown[] = [null];
  let index = 0;
  const listeners = new Set<(event: PopStateEvent) => void>();
  const pendingMicrotasks: Array<() => void> = [];
  let nextTimerId = 1;
  const timers = new Map<number, () => void>();

  const dispatchPop = () => {
    const state = stack[index];
    const event = { state } as PopStateEvent;
    for (const fn of listeners) {
      fn(event);
    }
  };

  const history: HistoryLike = {
    get state() {
      return stack[index];
    },
    pushState(data) {
      stack.splice(index + 1);
      stack.push(data);
      index = stack.length - 1;
    },
    replaceState(data) {
      stack[index] = data;
    },
    go(delta = 0) {
      const next = index + delta;
      if (next < 0 || next >= stack.length) return;
      index = next;
      dispatchPop();
    },
  };

  const win: WindowLike = {
    history,
    addEventListener(_type, listener) {
      listeners.add(listener);
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener);
    },
    setTimeout(handler) {
      const id = nextTimerId++;
      timers.set(id, handler);
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
  };

  const flushMicrotasks = () => {
    while (pendingMicrotasks.length > 0) {
      const fn = pendingMicrotasks.shift()!;
      fn();
    }
  };

  const runTimers = () => {
    const copy = Array.from(timers.entries());
    timers.clear();
    for (const [, fn] of copy) {
      fn();
    }
  };

  const pressPhoneBack = () => {
    assert.ok(index > 0, 'Cannot go back past index 0 (OS would exit app)');
    index -= 1;
    dispatchPop();
  };

  return {
    win,
    scheduleMicrotask: (fn: () => void) => pendingMicrotasks.push(fn),
    flushMicrotasks,
    runTimers,
    pressPhoneBack,
    getIndex: () => index,
    getLength: () => stack.length,
  };
}

describe('BackNavigationController (mobile/PWA Back button)', () => {
  it('closes LIFO overlays first (including multi-step sheet) before navigating tabs', () => {
    const env = createMockWindow();
    const navEvents: NavTab[] = [];
    let exitHints = 0;

    const controller = new BackNavigationController(env.win, {
      scheduleMicrotask: env.scheduleMicrotask,
    });
    controller.init('mesas', {
      onNavChange: (nav) => navEvents.push(nav),
      onExitHint: () => {
        exitHints += 1;
      },
    });

    // Navigate Mesas -> Comanda
    controller.syncNav('comanda');
    assert.equal(controller.getActiveNav(), 'comanda');

    // Open Detallado sheet (step 1) and advance to step 2 (pay)
    let sheetOpen = true;
    let step: 'pick' | 'pay' = 'pick';
    const releaseSheet = controller.pushOverlay('detailed-sale-sheet', () => {
      sheetOpen = false;
    });
    step = 'pay';
    const releasePay = controller.pushOverlay('detailed-sale-pay', () => {
      step = 'pick';
    });

    // 1st Back -> returns from step 2 (pay) to step 1 (pick), keeping sheet open
    env.pressPhoneBack();
    releasePay();
    assert.equal(step, 'pick');
    assert.equal(sheetOpen, true);
    assert.equal(navEvents.length, 0);

    // 2nd Back -> closes sheet, stays on Comanda
    env.pressPhoneBack();
    releaseSheet();
    assert.equal(sheetOpen, false);
    assert.equal(navEvents.length, 0);

    // 3rd Back -> returns from Comanda to Mesas
    env.pressPhoneBack();
    assert.deepEqual(navEvents, ['mesas']);
    assert.equal(controller.getActiveNav(), 'mesas');
    assert.equal(exitHints, 0);

    // 4th Back at root (Mesas) -> warns user instead of exiting immediately
    env.pressPhoneBack();
    assert.equal(exitHints, 1);
    assert.equal(controller.isAtExitGuard(), true);
    assert.equal(env.getIndex(), 0); // Second immediate Back would exit app naturally!

    // Waiting out the 2s window re-arms the exit guard
    env.runTimers();
    assert.equal(controller.isAtExitGuard(), false);
    assert.equal(env.getIndex(), 1);
  });

  it('cleans up history silently when closing a modal via UI button', () => {
    const env = createMockWindow();
    const navEvents: NavTab[] = [];
    let exitHints = 0;

    const controller = new BackNavigationController(env.win, {
      scheduleMicrotask: env.scheduleMicrotask,
    });
    controller.init('mesas', {
      onNavChange: (nav) => navEvents.push(nav),
      onExitHint: () => {
        exitHints += 1;
      },
    });

    const releaseSheet = controller.pushOverlay('bcv-rate-sheet', () => undefined);
    assert.equal(env.getIndex(), 2);

    // Close via × button (not phone Back)
    releaseSheet();
    env.flushMicrotasks();

    assert.equal(env.getIndex(), 1);
    assert.equal(navEvents.length, 0);
    assert.equal(exitHints, 0);
  });

  it('absorbs overlay rollback cleanly when a sheet closes and navigates to Comanda in one commit', () => {
    const env = createMockWindow();
    const navEvents: NavTab[] = [];

    const controller = new BackNavigationController(env.win, {
      scheduleMicrotask: env.scheduleMicrotask,
    });
    controller.init('mesas', {
      onNavChange: (nav) => navEvents.push(nav),
      onExitHint: () => undefined,
    });

    // Open "Nueva cuenta" sheet on Mesas
    const releaseSheet = controller.pushOverlay('mesas-new-tab-sheet', () => undefined);
    assert.equal(env.getIndex(), 2);

    // User taps "Crear y abrir": sheet unmounts first (release), then App syncs nav to 'comanda'
    releaseSheet();
    controller.syncNav('comanda');
    env.flushMicrotasks();

    // History index stays at 2 ([exit-guard, mesas, comanda]), and pressing Back returns cleanly to Mesas
    assert.equal(env.getIndex(), 2);
    env.pressPhoneBack();
    assert.deepEqual(navEvents, ['mesas']);
  });
});
