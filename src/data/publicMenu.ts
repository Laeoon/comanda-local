import { getEffectiveProductAvailability } from './inventory.ts';
import { isOptionChoiceAvailable } from './options.ts';
import type { AppSettings, Product, StockItem } from '../types.ts';
import { round2 } from '../utils/format.ts';

export interface PublicMenuOptionChoice {
  label: string;
  priceDeltaUsd?: number;
}

export interface PublicMenuOptionGroup {
  label: string;
  requiredCount: number;
  choices: PublicMenuOptionChoice[];
}

export interface PublicMenuItem {
  id: string;
  nombre: string;
  categoria: string;
  precioUsd: number;
  description?: string;
  sortOrder?: number;
  optionGroups?: PublicMenuOptionGroup[];
}

export interface PublicMenuDocument {
  businessName: string;
  bcvRate: number;
  updatedAt: string;
  items: PublicMenuItem[];
}

export function normalizePublicMenuSortOrder(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.max(0, Math.min(9999, Math.floor(raw)));
}

export function sortPublicMenuItems<T extends { nombre: string; sortOrder?: number }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => {
    const orderA = normalizePublicMenuSortOrder(a.sortOrder) ?? 9999;
    const orderB = normalizePublicMenuSortOrder(b.sortOrder) ?? 9999;
    if (orderA !== orderB) return orderA - orderB;
    return a.nombre.localeCompare(b.nombre, 'es');
  });
}

export function resolvePublicBrandName(rawName?: string): string {
  const cleaned = rawName?.trim() ?? '';
  if (!cleaned || cleaned.toLowerCase() === 'comanda local') {
    return 'PLAY · CAFÉ';
  }
  return cleaned;
}

export function getPublicMenuUrl(origin?: string, pathname?: string): string {
  const safeOrigin =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : 'https://laeoon.github.io');
  const safePath =
    pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/comanda-local/');
  const normalizedPath = safePath.endsWith('/') ? safePath : `${safePath.replace(/\/[^/]*$/, '/')}`;
  return `${safeOrigin}${normalizedPath}?menu=1`;
}

/**
 * Projects live menu data into a strictly public, read-only document.
 * Hides items with showInPublicMenu === false (independent of Caja availability),
 * hides unavailable / cascade-OFF products & options, and strips stock/cost/staff fields.
 */
export function buildPublicMenuDocument(
  settings: Pick<AppSettings, 'businessName' | 'bcvRate'>,
  products: readonly Product[],
  stockItems: readonly StockItem[],
  updatedAt = new Date().toISOString(),
): PublicMenuDocument {
  const items: PublicMenuItem[] = [];

  for (const p of products) {
    if (p.showInPublicMenu === false) continue;
    if (!getEffectiveProductAvailability(p, stockItems).available) continue;

    const optionGroups: PublicMenuOptionGroup[] = [];
    for (const g of p.optionGroups ?? []) {
      const choices: PublicMenuOptionChoice[] = [];
      for (const c of g.choices) {
        if (!isOptionChoiceAvailable(c, products, stockItems)) continue;
        choices.push({
          label: c.label,
          ...(c.priceDeltaUsd && c.priceDeltaUsd > 0
            ? { priceDeltaUsd: round2(c.priceDeltaUsd) }
            : {}),
        });
      }
      if (choices.length > 0) {
        optionGroups.push({
          label: g.label,
          requiredCount: g.requiredCount,
          choices,
        });
      }
    }

    const sortOrder = normalizePublicMenuSortOrder(p.sortOrder);
    items.push({
      id: p.id,
      nombre: p.nombre,
      categoria: p.categoria,
      precioUsd: round2(p.precioUsd),
      ...(p.description?.trim() ? { description: p.description.trim() } : {}),
      ...(sortOrder !== undefined ? { sortOrder } : {}),
      ...(optionGroups.length > 0 ? { optionGroups } : {}),
    });
  }

  return {
    businessName: resolvePublicBrandName(settings.businessName),
    bcvRate: round2(settings.bcvRate > 0 ? settings.bcvRate : 1),
    updatedAt,
    items: sortPublicMenuItems(items),
  };
}

export function isPublicMenuRoute(search?: string, hash?: string): boolean {
  const s = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const h = hash ?? (typeof window !== 'undefined' ? window.location.hash : '');
  if (h === '#/menu' || h === '#menu') return true;
  try {
    return new URLSearchParams(s).get('menu') === '1';
  } catch {
    return false;
  }
}
