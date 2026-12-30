import {
  getNotificationAutoCloseMs,
  mapAlertKindToSoundKind,
  type LiveAlertEvent,
} from './alerts.ts';

export type SoundKind = 'order' | 'ready' | 'stock' | 'inbox';

const MUTE_KEY = 'comanda_local_muted_v1';
const WAKE_LOCK_KEY = 'comanda_local_wakelock_v1';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export function unlockAlertAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
  } catch {
    // Ignore autoplay errors before user interaction
  }
}

export function isAlertsMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setAlertsMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function isWakeLockEnabled(): boolean {
  try {
    return window.localStorage.getItem(WAKE_LOCK_KEY) === '1';
  } catch {
    return false;
  }
}

export function setWakeLockEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(WAKE_LOCK_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function supportsWakeLock(): boolean {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export async function requestNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await window.Notification.requestPermission();
  } catch {
    return window.Notification.permission;
  }
}

function getVibrationPattern(kind: SoundKind): number[] {
  if (kind === 'order' || kind === 'inbox') return [260, 120, 260, 120, 400];
  if (kind === 'ready') return [200, 100, 280];
  return [180, 90, 180];
}

export function vibrateAlert(kind: SoundKind): void {
  if (isAlertsMuted()) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(getVibrationPattern(kind));
  } catch {
    // Vibration may be unavailable or blocked on some browsers
  }
}

/**
 * Plays a clear, loud Web Audio bell (mobile) or balanced chime (desktop).
 * Respects user mute preference silently.
 */
export function playAlertSound(
  kind: SoundKind = 'order',
  options?: { desktop?: boolean },
): void {
  if (isAlertsMuted()) return;
  const desktop = Boolean(options?.desktop);
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    const peakGain = desktop ? 0.34 : 0.78;
    const toneSpacing = desktop ? 0.14 : 0.15;
    const toneDuration = desktop ? 0.24 : 0.3;

    const freqs =
      kind === 'order' || kind === 'inbox'
        ? desktop
          ? [880, 1174.66]
          : [880, 1174.66, 880]
        : kind === 'ready'
          ? [659.25, 1046.5]
          : [523.25, 659.25];

    freqs.forEach((freq, idx) => {
      const start = now + idx * toneSpacing;
      const oscMain = ctx.createOscillator();
      const oscHarmonic = ctx.createOscillator();
      const gainMain = ctx.createGain();
      const gainHarmonic = ctx.createGain();

      oscMain.type = 'triangle';
      oscMain.frequency.setValueAtTime(freq, start);
      gainMain.gain.setValueAtTime(0.0001, start);
      gainMain.gain.exponentialRampToValueAtTime(peakGain, start + 0.015);
      gainMain.gain.exponentialRampToValueAtTime(0.0001, start + toneDuration);

      oscHarmonic.type = 'sine';
      oscHarmonic.frequency.setValueAtTime(freq * 2, start);
      gainHarmonic.gain.setValueAtTime(0.0001, start);
      gainHarmonic.gain.exponentialRampToValueAtTime(peakGain * 0.28, start + 0.012);
      gainHarmonic.gain.exponentialRampToValueAtTime(0.0001, start + toneDuration * 0.75);

      oscMain.connect(gainMain);
      oscHarmonic.connect(gainHarmonic);
      gainMain.connect(ctx.destination);
      gainHarmonic.connect(ctx.destination);

      oscMain.start(start);
      oscHarmonic.start(start);
      oscMain.stop(start + toneDuration + 0.02);
      oscHarmonic.stop(start + toneDuration * 0.78 + 0.02);
    });
  } catch {
    // Autoplay may be blocked before first user gesture; fail silently
  }
}

export function playSoftChime(kind: 'order' | 'ready' | 'inbox' = 'order'): void {
  playAlertSound(kind, { desktop: true });
}

export async function showSystemNotification(params: {
  title: string;
  body: string;
  tag: string;
  kind: SoundKind;
  desktop: boolean;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (window.Notification.permission !== 'granted') return false;

  const autoCloseMs = getNotificationAutoCloseMs(params.desktop);

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      const options: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
        body: params.body,
        icon: './icon-192.png',
        badge: './icon-192.png',
        tag: params.tag,
        renotify: true,
        requireInteraction: false,
        data: { kind: params.kind },
      };
      if (!params.desktop) {
        options.vibrate = getVibrationPattern(params.kind);
      }
      await reg.showNotification(params.title, options);
      if (autoCloseMs !== null) {
        window.setTimeout(() => {
          void reg
            .getNotifications({ tag: params.tag })
            .then((list) => list.forEach((n) => n.close()))
            .catch(() => undefined);
        }, autoCloseMs);
      }
      return true;
    }
  } catch {
    // Fall through to window.Notification
  }

  try {
    const notification = new window.Notification(params.title, {
      body: params.body,
      icon: './icon-192.png',
      tag: params.tag,
    });
    if (autoCloseMs !== null) {
      window.setTimeout(() => {
        notification.close();
      }, autoCloseMs);
    }
    return true;
  } catch {
    return false;
  }
}

export function triggerLiveAlert(
  event: LiveAlertEvent,
  options: { desktop: boolean },
): void {
  if (isAlertsMuted()) return;
  const soundKind = mapAlertKindToSoundKind(event.kind);
  playAlertSound(soundKind, { desktop: options.desktop });
  if (!options.desktop) {
    vibrateAlert(soundKind);
  }
  void showSystemNotification({
    title: event.title,
    body: event.body,
    tag: `comanda-${event.kind}`,
    kind: soundKind,
    desktop: options.desktop,
  });
}
