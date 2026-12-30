import {
  computeOptionPriceDeltaUsd,
  formatSelectedOptionsSummary,
  formatToboProgressSummary,
} from '../data/options.ts';
import type { ClosedTabItem, OpenTab, Product, TabItem } from '../types.ts';
import { round2, usdToBs } from './format.ts';

export function buildTabItemNoteSummary(item: TabItem): string | undefined {
  const optionsSummary = formatSelectedOptionsSummary(item.selectedOptions);
  const toboSummary = item.isTobo
    ? formatToboProgressSummary(item.toboDelivered ?? 0, item.toboTotal ?? 10)
    : '';
  const parts = [
    optionsSummary,
    toboSummary,
    item.mixerLabel ? `Con ${item.mixerLabel}` : '',
    item.removed && item.removed.length > 0 ? `Sin ${item.removed.join(', ')}` : '',
    item.extras && item.extras.length > 0
      ? `+ ${item.extras.map((e) => e.label).join(', ')}`
      : '',
    item.note ? item.note : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

export interface SplitLineMove {
  lineKey: string;
  quantity: number;
}

export interface SplitTabResult {
  movedItems: TabItem[];
  nextSourceItems: TabItem[];
  totalMoved: number;
}

export function getTabItemLineKey(item: TabItem, idx: number): string {
  return item.lineId ?? `${item.productId}_${idx}`;
}

export function matchesTabItemKey(item: TabItem, idx: number, key: string): boolean {
  if (item.lineId && item.lineId === key) return true;
  if (`${item.productId}_${idx}` === key) return true;
  return !item.lineId && item.productId === key;
}

export function splitTabItemsByLineKey(
  sourceItems: ReadonlyArray<TabItem>,
  moves: ReadonlyArray<SplitLineMove>,
): SplitTabResult {
  const moveMap = new Map<string, number>();
  for (const m of moves) {
    const q = Math.max(0, Math.floor(m.quantity));
    if (q > 0) {
      moveMap.set(m.lineKey, (moveMap.get(m.lineKey) ?? 0) + q);
    }
  }

  let totalMoved = 0;
  const movedItems: TabItem[] = [];
  const nextSourceItems: TabItem[] = [];

  sourceItems.forEach((item, idx) => {
    const lineKey = getTabItemLineKey(item, idx);
    const req = moveMap.get(lineKey) ?? 0;
    const actual = Math.min(req, item.cantidad);
    if (actual > 0) {
      movedItems.push({ ...item, cantidad: actual });
      moveMap.set(lineKey, req - actual);
      totalMoved += actual;
    }
    const remaining = item.cantidad - actual;
    if (remaining > 0) {
      nextSourceItems.push({ ...item, cantidad: remaining });
    }
  });

  return { movedItems, nextSourceItems, totalMoved };
}

export interface PartialCheckoutPlan {
  isFullClose: boolean;
  movedItems: TabItem[];
  nextSourceItems: TabItem[];
  totalMoved: number;
  closedItems: ClosedTabItem[];
  deliveryFeeUsd: number;
  totalUsd: number;
  totalBs: number;
  ticketName: string;
  soldQuantities: Array<{ productId: string; sold: number }>;
}

export function buildPartialCheckoutPlan(params: {
  tab: OpenTab;
  moves: ReadonlyArray<SplitLineMove>;
  products: ReadonlyArray<Product>;
  bcvRate: number;
  payerName?: string;
}): PartialCheckoutPlan {
  const { tab, moves, products, bcvRate, payerName } = params;
  const { movedItems, nextSourceItems, totalMoved } = splitTabItemsByLineKey(tab.items, moves);
  const isFullClose = totalMoved > 0 && nextSourceItems.length === 0;
  const productMap = new Map(products.map((p) => [p.id, p]));

  const closedItems: ClosedTabItem[] = movedItems.map((item) => {
    const liveProduct = productMap.get(item.productId);
    const extrasSum = (item.extras ?? []).reduce((s, e) => s + e.priceUsd, 0);
    const optionsDelta = computeOptionPriceDeltaUsd(item.selectedOptions);
    const unitUsd = liveProduct
      ? round2(liveProduct.precioUsd + extrasSum + optionsDelta)
      : item.precioUsd;
    const nombre = liveProduct ? liveProduct.nombre : item.nombre;
    const subtotalUsd = round2(unitUsd * item.cantidad);
    const subtotalBs = usdToBs(subtotalUsd, bcvRate);
    const noteSummary = buildTabItemNoteSummary(item);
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

  // Delivery fee is charged only when closing the final remaining items on the tab
  const deliveryFeeUsd =
    isFullClose && tab.serviceType === 'delivery'
      ? round2(Math.max(0, tab.deliveryFeeUsd ?? 0))
      : 0;

  const totalUsd = round2(
    closedItems.reduce((sum, i) => sum + i.subtotalUsd, 0) + deliveryFeeUsd,
  );
  const totalBs = usdToBs(totalUsd, bcvRate);

  const cleanPayer = payerName?.trim() ?? '';
  const rawName = isFullClose
    ? cleanPayer
      ? `${tab.nombre} · ${cleanPayer}`
      : tab.nombre
    : cleanPayer
      ? `${tab.nombre} · ${cleanPayer}`
      : `${tab.nombre} (Parcial)`;
  const ticketName = rawName.slice(0, 100);

  const soldMap = new Map<string, number>();
  for (const item of movedItems) {
    soldMap.set(item.productId, (soldMap.get(item.productId) ?? 0) + item.cantidad);
    for (const md of item.mixerDeductions ?? []) {
      soldMap.set(md.productId, (soldMap.get(md.productId) ?? 0) + md.qty * item.cantidad);
    }
  }
  const soldQuantities = Array.from(soldMap.entries()).map(([productId, sold]) => ({
    productId,
    sold,
  }));

  return {
    isFullClose,
    movedItems,
    nextSourceItems,
    totalMoved,
    closedItems,
    deliveryFeeUsd,
    totalUsd,
    totalBs,
    ticketName,
    soldQuantities,
  };
}
