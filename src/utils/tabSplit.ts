import type { TabItem } from '../types.ts';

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
