import type {
  AppState,
  ClosedTab,
  ClosedTabItem,
  ClosedTabStatus,
  MixerChoice,
  OpenTab,
  PaymentAllocation,
  PaymentChannelConfig,
  PaymentChannelId,
  Product,
  ProductExtra,
  RecipeComponent,
  SelectedExtra,
  ShiftCashFund,
  StockArea,
  TabItem,
  ThemeMode,
} from '../types.ts';
import {
  CANONICAL_PAYMENT_CHANNELS,
  createDefaultPaymentChannels,
  DEFAULT_CASH_FUND,
  DEFAULT_SHIFT_CUTOFF_HOUR,
  SCHEMA_VERSION,
} from '../types.ts';
import { bsToUsd, getBusinessDayKey, getLocalDayKey, round2, usdToBs } from '../utils/format.ts';
import { normalizeBalancedAllocations } from './accounting.ts';
import { createDefaultMenuProducts } from './menuCatalog.ts';

export const STORAGE_KEY = 'comanda_local_db';

const VALID_CHANNEL_IDS = new Set<PaymentChannelId>(
  CANONICAL_PAYMENT_CHANNELS.map((ch) => ch.id),
);

const VALID_THEMES = new Set<ThemeMode>(['caribe_dark', 'caribe_light']);

export function createSeedState(): AppState {
  const now = new Date().toISOString();
  const todayKey = getBusinessDayKey(new Date(), DEFAULT_SHIFT_CUTOFF_HOUR);

  const products: Product[] = createDefaultMenuProducts();

  const openTabs: OpenTab[] = [
    {
      id: 'tab_mesa_1',
      nombre: 'Mesa 1',
      createdAt: now,
      updatedAt: now,
      items: [],
    },
    {
      id: 'tab_barra',
      nombre: 'Barra',
      createdAt: now,
      updatedAt: now,
      items: [],
    },
  ];

  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: now,
    settings: {
      bcvRate: 52.4,
      bcvUpdatedAt: now,
      businessName: 'Comanda Local',
      theme: 'caribe_dark',
      paymentChannels: createDefaultPaymentChannels(),
      defaultCashFund: { ...DEFAULT_CASH_FUND },
      shiftCutoffHour: DEFAULT_SHIFT_CUTOFF_HOUR,
    },
    products,
    openTabs,
    closedTabs: [],
    cashFundsByDay: {
      [todayKey]: { ...DEFAULT_CASH_FUND },
    },
    activeTabId: openTabs[0].id,
  };
}

export function createEmptyState(
  bcvRate = 52.4,
  businessName = 'Comanda Local',
  theme: ThemeMode = 'caribe_dark',
  shiftCutoffHour = DEFAULT_SHIFT_CUTOFF_HOUR,
): AppState {
  const now = new Date().toISOString();
  const todayKey = getBusinessDayKey(new Date(), shiftCutoffHour);
  const initialTab: OpenTab = {
    id: 'tab_mesa_1',
    nombre: 'Mesa 1',
    createdAt: now,
    updatedAt: now,
    items: [],
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: now,
    settings: {
      bcvRate: round2(bcvRate > 0 ? bcvRate : 52.4),
      bcvUpdatedAt: now,
      businessName: businessName.trim() || 'Comanda Local',
      theme,
      paymentChannels: createDefaultPaymentChannels(),
      defaultCashFund: { ...DEFAULT_CASH_FUND },
      shiftCutoffHour,
    },
    products: [],
    openTabs: [initialTab],
    closedTabs: [],
    cashFundsByDay: {
      [todayKey]: { ...DEFAULT_CASH_FUND },
    },
    activeTabId: initialTab.id,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeNumber(value: unknown, fallback: number, min = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, value);
}

function sanitizeAreaWithBarra(value: unknown): StockArea | 'barra' | undefined {
  return value === 'cocina' || value === 'botellas' || value === 'empaques' || value === 'barra'
    ? value
    : undefined;
}

function sanitizeExtras(raw: unknown): ProductExtra[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ProductExtra[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const label = typeof entry.label === 'string' ? entry.label.trim() : '';
    if (!id || !label) continue;
    const area = sanitizeAreaWithBarra(entry.area);
    out.push({
      id,
      label,
      priceUsd: round2(sanitizeNumber(entry.priceUsd, 0, 0)),
      ...(typeof entry.stockId === 'string' && entry.stockId.trim()
        ? { stockId: entry.stockId.trim() }
        : {}),
      ...(area ? { area } : {}),
      ...(typeof entry.qty === 'number' && Number.isFinite(entry.qty) && entry.qty > 0
        ? { qty: entry.qty }
        : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeMixerChoices(raw: unknown): MixerChoice[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: MixerChoice[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const label = typeof entry.label === 'string' ? entry.label.trim() : '';
    if (!id || !label) continue;
    const deductions: Array<{ productId: string; qty: number }> = [];
    if (Array.isArray(entry.deductions)) {
      for (const d of entry.deductions) {
        if (!isRecord(d)) continue;
        const productId = typeof d.productId === 'string' ? d.productId.trim() : '';
        const qty = sanitizeNumber(d.qty, 0, 0);
        if (productId && qty > 0) deductions.push({ productId, qty });
      }
    }
    out.push({ id, label, deductions });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeRecipe(raw: unknown): RecipeComponent[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: RecipeComponent[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const stockId = typeof entry.stockId === 'string' ? entry.stockId.trim() : '';
    const nombre = typeof entry.nombre === 'string' ? entry.nombre.trim() : '';
    const area = sanitizeAreaWithBarra(entry.area);
    const qty = sanitizeNumber(entry.qty, 0, 0);
    if (stockId && nombre && area && qty > 0) {
      out.push({ stockId, area, nombre, qty });
    }
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeProduct(raw: unknown, index: number): Product | null {
  if (!isRecord(raw)) return null;
  const nombre = typeof raw.nombre === 'string' ? raw.nombre.trim() : '';
  if (!nombre) return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `prod_imp_${index}`;
  const categoria =
    typeof raw.categoria === 'string' && raw.categoria.trim() ? raw.categoria.trim() : 'Otros';
  const station =
    raw.station === 'barra' || raw.station === 'cocina' || raw.station === 'otro'
      ? raw.station
      : undefined;
  const removableIngredients = Array.isArray(raw.removableIngredients)
    ? raw.removableIngredients
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim())
    : undefined;
  const extras = sanitizeExtras(raw.extras);
  const mixerChoices = sanitizeMixerChoices(raw.mixerChoices);
  const recipe = sanitizeRecipe(raw.recipe);

  const description =
    typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim().slice(0, 200)
      : undefined;
  const sortOrder =
    typeof raw.sortOrder === 'number' && Number.isFinite(raw.sortOrder)
      ? Math.max(0, Math.min(9999, Math.floor(raw.sortOrder)))
      : undefined;

  return {
    id,
    nombre,
    categoria,
    precioUsd: round2(sanitizeNumber(raw.precioUsd, 0, 0)),
    stock: Math.floor(sanitizeNumber(raw.stock, 0, 0)),
    stockMinimo: Math.floor(sanitizeNumber(raw.stockMinimo, 0, 0)),
    usageCount: Math.floor(sanitizeNumber(raw.usageCount, 0, 0)),
    ...(typeof raw.available === 'boolean' ? { available: raw.available } : {}),
    ...(station ? { station } : {}),
    ...(typeof raw.isQuickBeer === 'boolean' ? { isQuickBeer: raw.isQuickBeer } : {}),
    ...(typeof raw.isService === 'boolean' ? { isService: raw.isService } : {}),
    ...(description ? { description } : {}),
    ...(typeof raw.showInPublicMenu === 'boolean'
      ? { showInPublicMenu: raw.showInPublicMenu }
      : {}),
    ...(sortOrder !== undefined ? { sortOrder } : {}),
    ...(removableIngredients && removableIngredients.length > 0
      ? { removableIngredients }
      : {}),
    ...(extras ? { extras } : {}),
    ...(mixerChoices ? { mixerChoices } : {}),
    ...(recipe ? { recipe } : {}),
  };
}

function sanitizeTabItem(raw: unknown): TabItem | null {
  if (!isRecord(raw)) return null;
  const productId = typeof raw.productId === 'string' ? raw.productId.trim() : '';
  const nombre = typeof raw.nombre === 'string' ? raw.nombre.trim() : '';
  const cantidad = Math.floor(sanitizeNumber(raw.cantidad, 0, 0));
  if (!productId || !nombre || cantidad <= 0) return null;
  const station =
    raw.station === 'barra' || raw.station === 'cocina' || raw.station === 'otro'
      ? raw.station
      : undefined;
  const prepStatus =
    raw.prepStatus === 'pending' ||
    raw.prepStatus === 'preparing' ||
    raw.prepStatus === 'ready' ||
    raw.prepStatus === 'delivered'
      ? raw.prepStatus
      : undefined;
  const removed = Array.isArray(raw.removed)
    ? raw.removed
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim())
    : undefined;
  const extras = sanitizeExtras(raw.extras) as SelectedExtra[] | undefined;
  const mixerDeductions = Array.isArray(raw.mixerDeductions)
    ? raw.mixerDeductions
        .filter(
          (d): d is { productId: string; qty: number } =>
            isRecord(d) &&
            typeof d.productId === 'string' &&
            d.productId.trim().length > 0 &&
            typeof d.qty === 'number' &&
            Number.isFinite(d.qty) &&
            d.qty > 0,
        )
        .map((d) => ({ productId: d.productId.trim(), qty: d.qty }))
    : undefined;

  return {
    ...(typeof raw.lineId === 'string' && raw.lineId.trim() ? { lineId: raw.lineId.trim() } : {}),
    productId,
    nombre,
    precioUsd: round2(sanitizeNumber(raw.precioUsd, 0, 0)),
    cantidad,
    ...(removed && removed.length > 0 ? { removed } : {}),
    ...(extras && extras.length > 0 ? { extras } : {}),
    ...(typeof raw.mixerLabel === 'string' && raw.mixerLabel.trim()
      ? { mixerLabel: raw.mixerLabel.trim() }
      : {}),
    ...(mixerDeductions && mixerDeductions.length > 0 ? { mixerDeductions } : {}),
    ...(typeof raw.note === 'string' && raw.note.trim() ? { note: raw.note.trim() } : {}),
    ...(station ? { station } : {}),
    ...(typeof raw.isQuickBeer === 'boolean' ? { isQuickBeer: raw.isQuickBeer } : {}),
    ...(prepStatus ? { prepStatus } : {}),
    ...(typeof raw.orderedAt === 'string' && raw.orderedAt.trim()
      ? { orderedAt: raw.orderedAt.trim() }
      : {}),
  };
}

function sanitizeOpenTab(raw: unknown, index: number): OpenTab | null {
  if (!isRecord(raw)) return null;
  const nombre = typeof raw.nombre === 'string' ? raw.nombre.trim() : '';
  if (!nombre) return null;
  const now = new Date().toISOString();
  const items = Array.isArray(raw.items)
    ? raw.items.map(sanitizeTabItem).filter((item): item is TabItem => item !== null)
    : [];
  const draftItems = Array.isArray(raw.draftItems)
    ? raw.draftItems.map(sanitizeTabItem).filter((item): item is TabItem => item !== null)
    : [];
  const lastRoundItems = Array.isArray(raw.lastRoundItems)
    ? raw.lastRoundItems.map(sanitizeTabItem).filter((item): item is TabItem => item !== null)
    : [];

  const kind =
    raw.kind === 'detallado'
      ? 'detallado'
      : raw.kind === 'interno'
        ? 'interno'
        : undefined;
  const serviceType =
    raw.serviceType === 'local' || raw.serviceType === 'llevar' || raw.serviceType === 'delivery'
      ? raw.serviceType
      : undefined;

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `tab_imp_${index}`,
    nombre,
    ...(kind ? { kind } : {}),
    ...(serviceType ? { serviceType } : {}),
    ...(typeof raw.deliveryFeeUsd === 'number' && Number.isFinite(raw.deliveryFeeUsd)
      ? { deliveryFeeUsd: round2(Math.max(0, raw.deliveryFeeUsd)) }
      : {}),
    ...(typeof raw.deliveryAddress === 'string' && raw.deliveryAddress.trim()
      ? { deliveryAddress: raw.deliveryAddress.trim() }
      : {}),
    ...(typeof raw.createdByUid === 'string' && raw.createdByUid.trim()
      ? { createdByUid: raw.createdByUid.trim() }
      : {}),
    ...(typeof raw.createdByName === 'string' && raw.createdByName.trim()
      ? { createdByName: raw.createdByName.trim() }
      : {}),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
    items,
    ...(draftItems.length > 0 ? { draftItems } : {}),
    ...(lastRoundItems.length > 0 ? { lastRoundItems } : {}),
  };
}

function sanitizeClosedItem(raw: unknown): ClosedTabItem | null {
  if (!isRecord(raw)) return null;
  const productId = typeof raw.productId === 'string' ? raw.productId : 'unknown';
  const nombre = typeof raw.nombre === 'string' ? raw.nombre.trim() : '';
  const cantidad = Math.floor(sanitizeNumber(raw.cantidad, 0, 0));
  if (!nombre || cantidad <= 0) return null;
  const precioUnitarioUsd = round2(sanitizeNumber(raw.precioUnitarioUsd, 0, 0));
  const subtotalUsd = round2(sanitizeNumber(raw.subtotalUsd, precioUnitarioUsd * cantidad, 0));
  const subtotalBs = round2(sanitizeNumber(raw.subtotalBs, 0, 0));
  const noteSummary =
    typeof raw.noteSummary === 'string' && raw.noteSummary.trim()
      ? raw.noteSummary.trim()
      : undefined;
  return {
    productId,
    nombre,
    cantidad,
    precioUnitarioUsd,
    subtotalUsd,
    subtotalBs,
    ...(noteSummary ? { noteSummary } : {}),
  };
}

function sanitizePaymentChannels(raw: unknown): PaymentChannelConfig[] {
  const defaults = createDefaultPaymentChannels();
  if (!Array.isArray(raw)) return defaults;

  const customMap = new Map<PaymentChannelId, { label: string; enabled: boolean }>();
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const id = entry.id;
    if (typeof id !== 'string' || !VALID_CHANNEL_IDS.has(id as PaymentChannelId)) continue;
    const label = typeof entry.label === 'string' ? entry.label.trim() : '';
    const enabled = typeof entry.enabled === 'boolean' ? entry.enabled : true;
    customMap.set(id as PaymentChannelId, { label, enabled });
  }

  return defaults.map((def) => {
    const custom = customMap.get(def.id);
    if (!custom) return def;
    return {
      ...def,
      label: custom.label || def.label,
      enabled: custom.enabled,
    };
  });
}

function sanitizeCashFund(raw: unknown): ShiftCashFund {
  if (!isRecord(raw)) return { ...DEFAULT_CASH_FUND };
  const closedAt =
    typeof raw.closedAt === 'string' && raw.closedAt.trim() ? raw.closedAt.trim() : undefined;
  const closedByName =
    typeof raw.closedByName === 'string' && raw.closedByName.trim()
      ? raw.closedByName.trim()
      : undefined;
  return {
    usd: round2(sanitizeNumber(raw.usd, DEFAULT_CASH_FUND.usd, 0)),
    bs: round2(sanitizeNumber(raw.bs, DEFAULT_CASH_FUND.bs, 0)),
    ...(closedAt ? { closedAt } : {}),
    ...(closedByName ? { closedByName } : {}),
  };
}

function sanitizeCashFundsByDay(raw: unknown): Record<string, ShiftCashFund> {
  if (!isRecord(raw)) return {};
  const result: Record<string, ShiftCashFund> = {};
  for (const [dayKey, value] of Object.entries(raw)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) continue;
    result[dayKey] = sanitizeCashFund(value);
  }
  return result;
}

function sanitizePaymentAllocation(raw: unknown): PaymentAllocation | null {
  if (!isRecord(raw)) return null;
  const channelId = raw.channelId;
  if (typeof channelId !== 'string' || !VALID_CHANNEL_IDS.has(channelId as PaymentChannelId)) {
    return null;
  }
  const amountUsd = round2(sanitizeNumber(raw.amountUsd, 0, 0));
  const amountBs = round2(sanitizeNumber(raw.amountBs, 0, 0));
  if (amountUsd <= 0 && amountBs <= 0) return null;
  const labelSnapshot =
    typeof raw.labelSnapshot === 'string' && raw.labelSnapshot.trim()
      ? raw.labelSnapshot.trim()
      : undefined;
  const reference =
    typeof raw.reference === 'string' && raw.reference.trim()
      ? raw.reference.trim()
      : undefined;
  const receiptId =
    typeof raw.receiptId === 'string' && raw.receiptId.trim()
      ? raw.receiptId.trim()
      : undefined;
  return {
    channelId: channelId as PaymentChannelId,
    amountUsd,
    amountBs,
    ...(labelSnapshot ? { labelSnapshot } : {}),
    ...(reference ? { reference } : {}),
    ...(receiptId ? { receiptId } : {}),
  };
}

function migrateV1ClosedTabPayments(
  raw: Record<string, unknown>,
  totalUsd: number,
  totalBs: number,
  bcvRateSnapshot: number,
): PaymentAllocation[] {
  const legacyMethod = typeof raw.paymentMethod === 'string' ? raw.paymentMethod : 'efectivo_usd';

  if (legacyMethod === 'efectivo_usd') {
    return [
      {
        channelId: 'efectivo_usd',
        amountUsd: totalUsd,
        amountBs: totalBs,
        labelSnapshot: 'Efectivo $',
      },
    ];
  }

  if (legacyMethod === 'pago_movil') {
    return [
      {
        channelId: 'vzla_personal',
        amountUsd: totalUsd,
        amountBs: totalBs,
        labelSnapshot: 'Pago Móvil Bs (v1)',
      },
    ];
  }

  if (legacyMethod === 'punto') {
    return [
      {
        channelId: 'punto_banesco',
        amountUsd: totalUsd,
        amountBs: totalBs,
        labelSnapshot: 'Punto (v1)',
      },
    ];
  }

  if (legacyMethod === 'mixto' && isRecord(raw.mixedDetail)) {
    const efUsd = round2(sanitizeNumber(raw.mixedDetail.efectivoUsd, 0, 0));
    const pmBs = round2(sanitizeNumber(raw.mixedDetail.pagoMovilBs, 0, 0));
    const ptBs = round2(sanitizeNumber(raw.mixedDetail.puntoBs, 0, 0));

    const parts: PaymentAllocation[] = [];
    if (efUsd > 0) {
      parts.push({
        channelId: 'efectivo_usd',
        amountUsd: efUsd,
        amountBs: usdToBs(efUsd, bcvRateSnapshot),
        labelSnapshot: 'Efectivo $',
      });
    }
    if (pmBs > 0) {
      parts.push({
        channelId: 'vzla_personal',
        amountUsd: bsToUsd(pmBs, bcvRateSnapshot),
        amountBs: pmBs,
        labelSnapshot: 'Pago Móvil Bs (v1)',
      });
    }
    if (ptBs > 0) {
      parts.push({
        channelId: 'punto_banesco',
        amountUsd: bsToUsd(ptBs, bcvRateSnapshot),
        amountBs: ptBs,
        labelSnapshot: 'Punto (v1)',
      });
    }

    if (parts.length > 0) {
      // Scale or normalize allocations cleanly so migrated sums never violate immutable totalUsd/totalBs
      const rawUsdSum = round2(parts.reduce((s, p) => s + p.amountUsd, 0));
      const rawBsSum = round2(parts.reduce((s, p) => s + p.amountBs, 0));
      if (Math.abs(rawUsdSum - totalUsd) <= 0.05 && Math.abs(rawBsSum - totalBs) <= Math.max(1, bcvRateSnapshot * 0.05)) {
        return normalizeBalancedAllocations(parts, totalUsd, totalBs);
      }
      if (rawUsdSum > 0) {
        const scaled = parts.map((p) => {
          const ratio = p.amountUsd / rawUsdSum;
          return {
            ...p,
            amountUsd: round2(totalUsd * ratio),
            amountBs: round2(totalBs * ratio),
          };
        });
        return normalizeBalancedAllocations(scaled, totalUsd, totalBs);
      }
    }
  }

  return [
    {
      channelId: 'efectivo_bs',
      amountUsd: totalUsd,
      amountBs: totalBs,
      labelSnapshot: 'Cobro migrado (v1)',
    },
  ];
}

function sanitizeClosedTab(raw: unknown, index: number, sourceVersion: number): ClosedTab | null {
  if (!isRecord(raw)) return null;
  const nombre = typeof raw.nombre === 'string' ? raw.nombre.trim() : '';
  if (!nombre) return null;

  const closedAt = typeof raw.closedAt === 'string' ? raw.closedAt : new Date().toISOString();
  const parsedDate = new Date(closedAt);
  const fallbackDay = Number.isNaN(parsedDate.getTime())
    ? getLocalDayKey()
    : getLocalDayKey(parsedDate);
  const dayKey =
    typeof raw.dayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.dayKey)
      ? raw.dayKey
      : fallbackDay;

  // Preserve exact immutable snapshot values from prior closures
  const bcvRateSnapshot = round2(sanitizeNumber(raw.bcvRateSnapshot, 1, 0.01));
  const items = Array.isArray(raw.items)
    ? raw.items.map(sanitizeClosedItem).filter((item): item is ClosedTabItem => item !== null)
    : [];
  const totalUsd = round2(sanitizeNumber(raw.totalUsd, 0, 0));
  const totalBs = round2(sanitizeNumber(raw.totalBs, usdToBs(totalUsd, bcvRateSnapshot), 0));

  if (sourceVersion === 1) {
    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `closed_v1_${index}`,
      nombre,
      closedAt,
      dayKey,
      bcvRateSnapshot,
      status: 'paid',
      payments: migrateV1ClosedTabPayments(raw, totalUsd, totalBs, bcvRateSnapshot),
      tipUsd: 0,
      tipBs: 0,
      totalUsd,
      totalBs,
      items,
    };
  }

  const status: ClosedTabStatus =
    raw.status === 'debt' ? 'debt' : raw.status === 'voided' ? 'voided' : 'paid';
  const parsedPayments = Array.isArray(raw.payments)
    ? raw.payments
        .map(sanitizePaymentAllocation)
        .filter((p): p is PaymentAllocation => p !== null)
    : [];

  const payments =
    status === 'debt' || status === 'voided'
      ? []
      : parsedPayments.length > 0
        ? parsedPayments
        : [
            {
              channelId: 'efectivo_bs' as PaymentChannelId,
              amountUsd: totalUsd,
              amountBs: totalBs,
            },
          ];

  const tipUsd = status === 'voided' ? 0 : round2(sanitizeNumber(raw.tipUsd, 0, 0));
  const tipBs =
    status === 'voided'
      ? 0
      : round2(sanitizeNumber(raw.tipBs, tipUsd > 0 ? usdToBs(tipUsd, bcvRateSnapshot) : 0, 0));
  const tipChannelId =
    status !== 'voided' &&
    typeof raw.tipChannelId === 'string' &&
    VALID_CHANNEL_IDS.has(raw.tipChannelId as PaymentChannelId)
      ? (raw.tipChannelId as PaymentChannelId)
      : undefined;

  const kind =
    raw.kind === 'detallado'
      ? 'detallado'
      : raw.kind === 'interno'
        ? 'interno'
        : raw.kind === 'mesa'
          ? 'mesa'
          : undefined;
  const serviceType =
    raw.serviceType === 'local' || raw.serviceType === 'llevar' || raw.serviceType === 'delivery'
      ? raw.serviceType
      : undefined;
  const deliveryFeeUsd =
    typeof raw.deliveryFeeUsd === 'number' && Number.isFinite(raw.deliveryFeeUsd) && raw.deliveryFeeUsd >= 0
      ? round2(raw.deliveryFeeUsd)
      : undefined;
  const closedByUid =
    typeof raw.closedByUid === 'string' && raw.closedByUid.trim()
      ? raw.closedByUid.trim()
      : undefined;
  const closedByName =
    typeof raw.closedByName === 'string' && raw.closedByName.trim()
      ? raw.closedByName.trim()
      : undefined;
  const voidReason =
    status === 'voided' && typeof raw.voidReason === 'string' && raw.voidReason.trim()
      ? raw.voidReason.trim().slice(0, 120)
      : undefined;
  const voidNote =
    status === 'voided' && typeof raw.voidNote === 'string' && raw.voidNote.trim()
      ? raw.voidNote.trim().slice(0, 300)
      : undefined;
  const voidedAt =
    status === 'voided' && typeof raw.voidedAt === 'string' && raw.voidedAt.trim()
      ? raw.voidedAt.trim().slice(0, 40)
      : undefined;
  const voidedByUid =
    status === 'voided' && typeof raw.voidedByUid === 'string' && raw.voidedByUid.trim()
      ? raw.voidedByUid.trim().slice(0, 128)
      : undefined;
  const voidedByName =
    status === 'voided' && typeof raw.voidedByName === 'string' && raw.voidedByName.trim()
      ? raw.voidedByName.trim().slice(0, 120)
      : undefined;

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `closed_imp_${index}`,
    nombre,
    ...(kind ? { kind } : {}),
    ...(serviceType ? { serviceType } : {}),
    ...(deliveryFeeUsd !== undefined ? { deliveryFeeUsd } : {}),
    closedAt,
    dayKey,
    bcvRateSnapshot,
    status,
    payments,
    tipUsd,
    tipBs,
    ...(tipChannelId ? { tipChannelId } : {}),
    debtNote: typeof raw.debtNote === 'string' && raw.debtNote.trim() ? raw.debtNote.trim() : undefined,
    settledAt: status !== 'voided' && typeof raw.settledAt === 'string' ? raw.settledAt : undefined,
    ...(voidReason ? { voidReason } : {}),
    ...(voidNote ? { voidNote } : {}),
    ...(voidedAt ? { voidedAt } : {}),
    ...(voidedByUid ? { voidedByUid } : {}),
    ...(voidedByName ? { voidedByName } : {}),
    ...(closedByUid ? { closedByUid } : {}),
    ...(closedByName ? { closedByName } : {}),
    totalUsd,
    totalBs,
    items,
  };
}

export type ValidationResult =
  | { ok: true; state: AppState; migratedFromVersion?: number }
  | { ok: false; error: string };

export function validateAndMigrateState(raw: unknown): ValidationResult {
  if (!isRecord(raw)) {
    return { ok: false, error: 'El archivo JSON no tiene un formato de objeto válido.' };
  }

  const version = raw.schemaVersion;
  if (typeof version !== 'number' || (version !== 1 && version !== SCHEMA_VERSION)) {
    return {
      ok: false,
      error: `Versión de esquema no compatible (${String(version)}). Se esperaba v1 o v${SCHEMA_VERSION}.`,
    };
  }

  if (!isRecord(raw.settings) || !Array.isArray(raw.products)) {
    return {
      ok: false,
      error: 'Faltan secciones obligatorias (settings o products) en el respaldo.',
    };
  }

  const now = new Date().toISOString();
  const bcvRate = round2(sanitizeNumber(raw.settings.bcvRate, 52.4, 0.01));
  const bcvUpdatedAt =
    typeof raw.settings.bcvUpdatedAt === 'string' ? raw.settings.bcvUpdatedAt : now;
  const businessName =
    typeof raw.settings.businessName === 'string' && raw.settings.businessName.trim()
      ? raw.settings.businessName.trim()
      : 'Comanda Local';

  const theme: ThemeMode =
    typeof raw.settings.theme === 'string' && VALID_THEMES.has(raw.settings.theme as ThemeMode)
      ? (raw.settings.theme as ThemeMode)
      : 'caribe_dark';

  const paymentChannels =
    version === 2
      ? sanitizePaymentChannels(raw.settings.paymentChannels)
      : createDefaultPaymentChannels();

  const defaultCashFund =
    version === 2 ? sanitizeCashFund(raw.settings.defaultCashFund) : { ...DEFAULT_CASH_FUND };

  const shiftCutoffHour =
    version === 2 &&
    typeof raw.settings.shiftCutoffHour === 'number' &&
    Number.isFinite(raw.settings.shiftCutoffHour)
      ? Math.max(0, Math.min(23, Math.floor(raw.settings.shiftCutoffHour)))
      : DEFAULT_SHIFT_CUTOFF_HOUR;

  const defaultDeliveryFeeUsd =
    version === 2 &&
    typeof raw.settings.defaultDeliveryFeeUsd === 'number' &&
    Number.isFinite(raw.settings.defaultDeliveryFeeUsd) &&
    raw.settings.defaultDeliveryFeeUsd >= 0
      ? round2(raw.settings.defaultDeliveryFeeUsd)
      : undefined;

  const adminPin =
    version === 2 && typeof raw.settings.adminPin === 'string' && raw.settings.adminPin.trim()
      ? raw.settings.adminPin.trim()
      : undefined;

  const cashFundsByDay = version === 2 ? sanitizeCashFundsByDay(raw.cashFundsByDay) : {};

  const products = raw.products
    .map((p, i) => sanitizeProduct(p, i))
    .filter((p): p is Product => p !== null);

  const openTabs = Array.isArray(raw.openTabs)
    ? raw.openTabs
        .map((t, i) => sanitizeOpenTab(t, i))
        .filter((t): t is OpenTab => t !== null)
    : [];

  const closedTabs = Array.isArray(raw.closedTabs)
    ? raw.closedTabs
        .map((c, i) => sanitizeClosedTab(c, i, version))
        .filter((c): c is ClosedTab => c !== null)
    : [];

  const activeTabId =
    typeof raw.activeTabId === 'string' && openTabs.some((t) => t.id === raw.activeTabId)
      ? raw.activeTabId
      : openTabs[0]?.id ?? null;

  return {
    ok: true,
    migratedFromVersion: version !== SCHEMA_VERSION ? version : undefined,
    state: {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
      settings: {
        bcvRate,
        bcvUpdatedAt,
        businessName,
        theme,
        paymentChannels,
        defaultCashFund,
        shiftCutoffHour,
        ...(defaultDeliveryFeeUsd !== undefined ? { defaultDeliveryFeeUsd } : {}),
        ...(adminPin !== undefined ? { adminPin } : {}),
      },
      products,
      openTabs,
      closedTabs,
      cashFundsByDay,
      activeTabId,
    },
  };
}

export function loadState(): AppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedState();
      saveState(seed);
      return seed;
    }
    const parsed: unknown = JSON.parse(raw);
    const result = validateAndMigrateState(parsed);
    if (result.ok) {
      if (result.migratedFromVersion) {
        saveState(result.state);
      }
      return result.state;
    }
    const fallback = createSeedState();
    saveState(fallback);
    return fallback;
  } catch {
    return createSeedState();
  }
}

export function saveState(state: AppState): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function serializeBackup(state: AppState): string {
  return JSON.stringify(state, null, 2);
}
