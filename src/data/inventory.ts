import type {
  MixerChoice,
  Product,
  StockItem,
  StockTrackingMode,
  TabItem,
} from '../types.ts';
import { round2 } from '../utils/format.ts';

export function getStockTrackingMode(item: StockItem): StockTrackingMode {
  return item.trackingMode === 'toggle' ? 'toggle' : 'counted';
}

export function getEffectiveProductAvailability(
  product: Product,
  stockItems: readonly StockItem[],
): { available: boolean; blockedByStockNames: string[] } {
  const blockedByStockNames: string[] = [];
  for (const s of stockItems) {
    if (getStockTrackingMode(s) !== 'toggle' || s.available) continue;
    const links = s.linkedProducts ?? [];
    if (links.some((link) => link.productId === product.id)) {
      blockedByStockNames.push(s.nombre);
    }
  }
  const available = product.available !== false && blockedByStockNames.length === 0;
  return { available, blockedByStockNames };
}

export function isMixerChoiceAvailable(
  mixer: MixerChoice,
  products: readonly Product[],
  stockItems: readonly StockItem[],
): boolean {
  if (!mixer.deductions || mixer.deductions.length === 0) return true;
  const productMap = new Map(products.map((p) => [p.id, p]));
  for (const ded of mixer.deductions) {
    const prod = productMap.get(ded.productId);
    if (!prod) continue;
    if (!getEffectiveProductAvailability(prod, stockItems).available) {
      return false;
    }
  }
  return true;
}

export function getLinkedProductsForStockItem(
  item: StockItem,
  products: readonly Product[],
): Array<{ productId: string; nombre: string; qty: number }> {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const result: Array<{ productId: string; nombre: string; qty: number }> = [];
  for (const link of item.linkedProducts ?? []) {
    const prod = productMap.get(link.productId);
    result.push({
      productId: link.productId,
      nombre: prod?.nombre ?? link.productId,
      qty: link.qty,
    });
  }
  return result;
}

export interface ItemStockDeltas {
  /** Positive quantities to subtract from products */
  productDeltas: Map<string, number>;
  /** Positive quantities to subtract from counted stockItems */
  stockItemDeltas: Map<string, number>;
}

/**
 * Computes total product and linked counted stockItem quantities to deduct for a list of tab items.
 * When `skipAlreadyDeducted` is true, items already marked `stockDeducted: true` are ignored
 * to prevent double deduction when closing tabs whose rounds deducted on send.
 */
export function computeItemsStockDeltas(
  items: readonly TabItem[],
  stockItems: readonly StockItem[],
  options?: { skipAlreadyDeducted?: boolean },
): ItemStockDeltas {
  const skipAlreadyDeducted = Boolean(options?.skipAlreadyDeducted);
  const productDeltas = new Map<string, number>();
  const stockItemDeltas = new Map<string, number>();

  const countedLinksByProduct = new Map<string, Array<{ stockItemId: string; qty: number }>>();
  for (const s of stockItems) {
    if (getStockTrackingMode(s) !== 'counted') continue;
    for (const link of s.linkedProducts ?? []) {
      if (!Number.isFinite(link.qty) || link.qty <= 0) continue;
      const list = countedLinksByProduct.get(link.productId) ?? [];
      list.push({ stockItemId: s.id, qty: link.qty });
      countedLinksByProduct.set(link.productId, list);
    }
  }

  for (const item of items) {
    if (skipAlreadyDeducted && item.stockDeducted) continue;
    const itemQty = Number.isFinite(item.cantidad) ? item.cantidad : 0;
    if (itemQty <= 0) continue;

    productDeltas.set(
      item.productId,
      round2((productDeltas.get(item.productId) ?? 0) + itemQty),
    );

    for (const md of item.mixerDeductions ?? []) {
      if (!Number.isFinite(md.qty) || md.qty <= 0) continue;
      productDeltas.set(
        md.productId,
        round2((productDeltas.get(md.productId) ?? 0) + md.qty * itemQty),
      );
    }

    const links = countedLinksByProduct.get(item.productId);
    if (links) {
      for (const link of links) {
        stockItemDeltas.set(
          link.stockItemId,
          round2((stockItemDeltas.get(link.stockItemId) ?? 0) + link.qty * itemQty),
        );
      }
    }
  }

  return { productDeltas, stockItemDeltas };
}
