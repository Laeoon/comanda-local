import type { PaymentChannelConfig, PaymentChannelId } from '../types.ts';
import { CANONICAL_PAYMENT_CHANNELS } from '../types.ts';

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function usdToBs(usd: number, bcvRate: number): number {
  return round2(usd * bcvRate);
}

export function bsToUsd(bs: number, bcvRate: number): number {
  if (bcvRate <= 0) return 0;
  return round2(bs / bcvRate);
}

export function formatUsd(amount: number): string {
  const safe = round2(amount);
  const sign = safe < 0 ? '-' : '';
  return `${sign}$${Math.abs(safe).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatBs(amount: number): string {
  const safe = round2(amount);
  const sign = safe < 0 ? '-' : '';
  return `${sign}${Math.abs(safe).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} Bs`;
}

export function formatRate(rate: number): string {
  const safe = round2(rate);
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getLocalDayKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns the operational shift day key (YYYY-MM-DD).
 * For night-shift venues (default cutoff 6:00 AM), timestamps between 00:00 and 05:59
 * belong to the previous evening's shift so Friday night + Saturday early morning
 * stay unified in a single cash register closure.
 */
export function getBusinessDayKey(date: Date = new Date(), cutoffHour = 6): string {
  const safeCutoff = Math.max(0, Math.min(23, Math.floor(cutoffHour)));
  const shifted = new Date(date.getTime());
  if (safeCutoff > 0 && shifted.getHours() < safeCutoff) {
    shifted.setDate(shifted.getDate() - 1);
  }
  return getLocalDayKey(shifted);
}

export function getPreviousDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  if (!y || !m || !d) return dayKey;
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() - 1);
  return getLocalDayKey(date);
}

export function formatCutoffHourLabel(hour: number): string {
  const h = Math.max(0, Math.min(23, Math.floor(hour)));
  if (h === 0) return '12:00 AM';
  if (h === 12) return '12:00 PM';
  if (h > 12) return `${h - 12}:00 PM`;
  return `${h}:00 AM`;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('es-VE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-VE', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatDayLabel(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  if (!y || !m || !d) return dayKey;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('es-VE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

export function getChannelLabel(
  channelId: PaymentChannelId,
  channels: ReadonlyArray<PaymentChannelConfig> = CANONICAL_PAYMENT_CHANNELS,
): string {
  return (
    channels.find((ch) => ch.id === channelId)?.label ??
    CANONICAL_PAYMENT_CHANNELS.find((ch) => ch.id === channelId)?.label ??
    channelId
  );
}

export function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function parseDecimalInput(raw: string): number {
  const sanitized = raw.trim().replace(/[^0-9.,]/g, '');
  if (!sanitized) return Number.NaN;

  const hasDot = sanitized.includes('.');
  const hasComma = sanitized.includes(',');

  let normalized = sanitized;
  if (hasDot && hasComma) {
    // Mixed separators: the rightmost separator is the decimal mark; the other is thousands grouping.
    const lastDot = sanitized.lastIndexOf('.');
    const lastComma = sanitized.lastIndexOf(',');
    if (lastComma > lastDot) {
      normalized = sanitized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = sanitized.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = sanitized.split(',');
    normalized = parts.length > 2 ? parts.join('') : sanitized.replace(',', '.');
  } else if (hasDot) {
    const parts = sanitized.split('.');
    if (parts.length > 2) {
      normalized = parts.join('');
    }
  }

  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}
