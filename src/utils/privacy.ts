import { formatBs, formatUsd } from './format.ts';

export type AmountVisibilityMode = 'hidden' | 'partial' | 'full';

export type AmountScope =
  | 'aggregate_revenue'
  | 'channel_breakdown'
  | 'operational_cash_fund'
  | 'operational_debt'
  | 'operational_tips'
  | 'juridico_pending'
  | 'juridico_checked'
  | 'ticket_detail';

const PARTIAL_VISIBLE_SCOPES: ReadonlySet<AmountScope> = new Set<AmountScope>([
  'operational_cash_fund',
  'operational_debt',
  'operational_tips',
  'juridico_pending',
  'ticket_detail',
]);

export function isScopeVisible(mode: AmountVisibilityMode, scope: AmountScope): boolean {
  if (mode === 'full') return true;
  if (mode === 'hidden') return false;
  return PARTIAL_VISIBLE_SCOPES.has(scope);
}

export function displayUsd(amount: number, visible: boolean): string {
  return visible ? formatUsd(amount) : '$**';
}

export function displayBs(amount: number, visible: boolean): string {
  return visible ? formatBs(amount) : '** Bs';
}

export const PRIVACY_AUTO_HIDE_STORAGE_KEY = 'comanda_local_privacy_autohide_minutes_v1';
export const PRIVACY_AUTO_HIDE_OPTIONS = [0, 2, 5, 10] as const;
export type PrivacyAutoHideMinutes = (typeof PRIVACY_AUTO_HIDE_OPTIONS)[number];
export const DEFAULT_PRIVACY_AUTO_HIDE_MINUTES: PrivacyAutoHideMinutes = 5;

export function parsePrivacyAutoHideMinutes(raw: unknown): PrivacyAutoHideMinutes {
  const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  if (typeof value === 'number' && Number.isFinite(value)) {
    for (const option of PRIVACY_AUTO_HIDE_OPTIONS) {
      if (value === option) return option;
    }
  }
  return DEFAULT_PRIVACY_AUTO_HIDE_MINUTES;
}

export function loadPrivacyAutoHideMinutes(): PrivacyAutoHideMinutes {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return DEFAULT_PRIVACY_AUTO_HIDE_MINUTES;
  }
  try {
    return parsePrivacyAutoHideMinutes(window.localStorage.getItem(PRIVACY_AUTO_HIDE_STORAGE_KEY));
  } catch {
    return DEFAULT_PRIVACY_AUTO_HIDE_MINUTES;
  }
}

export function savePrivacyAutoHideMinutes(minutes: PrivacyAutoHideMinutes): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(PRIVACY_AUTO_HIDE_STORAGE_KEY, String(minutes));
  } catch {
    // Ignore storage quota errors
  }
}

export function getPrivacyAutoHideMs(minutes: PrivacyAutoHideMinutes): number | null {
  return minutes > 0 ? minutes * 60_000 : null;
}

export function shouldAutoHideAmounts(
  mode: AmountVisibilityMode,
  lastActivityAt: number,
  now: number,
  timeoutMs: number | null,
): boolean {
  return mode !== 'hidden' && timeoutMs !== null && timeoutMs > 0 && now - lastActivityAt >= timeoutMs;
}
