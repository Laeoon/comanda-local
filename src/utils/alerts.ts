import type {
  BossInboxItem,
  EffectivePermissions,
  OpenTab,
  Product,
  StationAlert,
  StockItem,
} from '../types.ts';

export type AlertKind =
  | 'order_kitchen'
  | 'order_bar'
  | 'order_ready'
  | 'station_cancel'
  | 'station_waste'
  | 'caja_removed'
  | 'item_disabled'
  | 'low_stock'
  | 'inbox_request';

export interface LiveAlertEvent {
  id: string;
  kind: AlertKind;
  title: string;
  body: string;
  createdAt: string;
  urgent: boolean;
}

export interface OperationalAlertSnapshot {
  pendingKitchenKeys: Set<string>;
  pendingBarKeys: Set<string>;
  readyKeys: Set<string>;
  kitchenItemLabels: Map<string, string>;
  barItemLabels: Map<string, string>;
  disabledProductIds: Set<string>;
  lowStockProductIds: Set<string>;
  disabledStockIds: Set<string>;
  lowStockItemIds: Set<string>;
  openInboxIds: Set<string>;
  stationAlertIds: Set<string>;
}

export const DESKTOP_NOTIFICATION_AUTO_CLOSE_MS = 5000;

export function isDesktopViewport(width?: number, coarsePointer?: boolean): boolean {
  if (typeof width === 'number' && typeof coarsePointer === 'boolean') {
    return width >= 960 && !coarsePointer;
  }
  if (typeof window === 'undefined') {
    return false;
  }
  const resolvedWidth = typeof width === 'number' ? width : window.innerWidth;
  const resolvedCoarse =
    typeof coarsePointer === 'boolean'
      ? coarsePointer
      : typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)').matches
        : false;
  return resolvedWidth >= 960 && !resolvedCoarse;
}

export function getNotificationAutoCloseMs(isDesktop: boolean): number | null {
  return isDesktop ? DESKTOP_NOTIFICATION_AUTO_CLOSE_MS : null;
}

function getTabItemAlertKey(
  tabId: string,
  item: { lineId?: string; productId: string; orderedAt?: string },
): string {
  return `${tabId}::${item.lineId ?? item.productId}::${item.orderedAt ?? ''}`;
}

function formatSummaryList(labels: readonly string[], maxItems = 3): string {
  if (labels.length === 0) return '';
  const shown = labels.slice(0, maxItems);
  const extra = labels.length - shown.length;
  return extra > 0 ? `${shown.join(', ')} y ${extra} más` : shown.join(', ');
}

export function buildAlertSnapshot(
  openTabs: readonly OpenTab[],
  products: readonly Product[],
  stockItems: readonly StockItem[],
  bossInbox: readonly BossInboxItem[],
  stationAlerts: readonly StationAlert[] = [],
): OperationalAlertSnapshot {
  const pendingKitchenKeys = new Set<string>();
  const pendingBarKeys = new Set<string>();
  const readyKeys = new Set<string>();
  const kitchenItemLabels = new Map<string, string>();
  const barItemLabels = new Map<string, string>();
  const disabledProductIds = new Set<string>();
  const lowStockProductIds = new Set<string>();
  const disabledStockIds = new Set<string>();
  const lowStockItemIds = new Set<string>();
  const openInboxIds = new Set<string>();
  const stationAlertIds = new Set<string>();

  for (const tab of openTabs) {
    for (const item of tab.items) {
      const status = item.prepStatus ?? 'pending';
      const key = getTabItemAlertKey(tab.id, item);
      const label = `${tab.nombre}: ${item.cantidad}× ${item.nombre}`;
      if (status === 'pending' || status === 'preparing') {
        if (item.station === 'cocina') {
          if (status === 'pending') pendingKitchenKeys.add(key);
          kitchenItemLabels.set(key, label);
        } else if (!item.isQuickBeer) {
          if (status === 'pending') pendingBarKeys.add(key);
          barItemLabels.set(key, label);
        }
      } else if (status === 'ready') {
        readyKeys.add(key);
      }
    }
  }

  for (const p of products) {
    if (p.available === false) {
      disabledProductIds.add(p.id);
    } else if (p.stock <= p.stockMinimo) {
      lowStockProductIds.add(p.id);
    }
  }

  for (const s of stockItems) {
    if (!s.available) {
      disabledStockIds.add(s.id);
    } else if (s.stock <= s.stockMinimo) {
      lowStockItemIds.add(s.id);
    }
  }

  for (const item of bossInbox) {
    if (item.status === 'open') {
      openInboxIds.add(item.id);
    }
  }

  for (const alert of stationAlerts) {
    stationAlertIds.add(alert.id);
  }

  return {
    pendingKitchenKeys,
    pendingBarKeys,
    readyKeys,
    kitchenItemLabels,
    barItemLabels,
    disabledProductIds,
    lowStockProductIds,
    disabledStockIds,
    lowStockItemIds,
    openInboxIds,
    stationAlertIds,
  };
}

export function mapAlertKindToSoundKind(
  kind: AlertKind,
): 'order' | 'ready' | 'stock' | 'inbox' {
  if (kind === 'order_kitchen' || kind === 'order_bar' || kind === 'caja_removed') return 'order';
  if (kind === 'order_ready') return 'ready';
  if (kind === 'inbox_request' || kind === 'station_cancel' || kind === 'station_waste') {
    return 'inbox';
  }
  return 'stock';
}

export function diffAlertSnapshots(params: {
  prev: OperationalAlertSnapshot;
  next: OperationalAlertSnapshot;
  openTabs: readonly OpenTab[];
  products: readonly Product[];
  stockItems: readonly StockItem[];
  bossInbox: readonly BossInboxItem[];
  stationAlerts?: readonly StationAlert[];
  permissions: EffectivePermissions;
  actorUid?: string;
  nowIso: string;
}): LiveAlertEvent[] {
  const {
    prev,
    next,
    openTabs,
    products,
    stockItems,
    bossInbox,
    stationAlerts = [],
    permissions,
    actorUid,
    nowIso,
  } = params;
  const events: LiveAlertEvent[] = [];

  const newKitchenLabels: string[] = [];
  const newBarLabels: string[] = [];
  const newReadyLabels: string[] = [];

  for (const tab of openTabs) {
    for (const item of tab.items) {
      const key = getTabItemAlertKey(tab.id, item);
      const label = `${tab.nombre}: ${item.cantidad}× ${item.nombre}`;
      if (
        permissions.canCocinero &&
        next.pendingKitchenKeys.has(key) &&
        !prev.pendingKitchenKeys.has(key)
      ) {
        newKitchenLabels.push(label);
      }
      if (
        permissions.canBartender &&
        next.pendingBarKeys.has(key) &&
        !prev.pendingBarKeys.has(key)
      ) {
        newBarLabels.push(label);
      }
      if (
        (permissions.canMesero || permissions.canCharge || permissions.canCajaFull) &&
        next.readyKeys.has(key) &&
        !prev.readyKeys.has(key)
      ) {
        newReadyLabels.push(label);
      }
    }
  }

  if (newKitchenLabels.length > 0) {
    events.push({
      id: `alt_kitchen_${nowIso}_${newKitchenLabels.length}`,
      kind: 'order_kitchen',
      title: 'Nuevo pedido en Cocina',
      body: formatSummaryList(newKitchenLabels),
      createdAt: nowIso,
      urgent: true,
    });
  }

  if (newBarLabels.length > 0) {
    events.push({
      id: `alt_bar_${nowIso}_${newBarLabels.length}`,
      kind: 'order_bar',
      title: 'Nuevo pedido en Barra',
      body: formatSummaryList(newBarLabels),
      createdAt: nowIso,
      urgent: true,
    });
  }

  if (newReadyLabels.length > 0) {
    events.push({
      id: `alt_ready_${nowIso}_${newReadyLabels.length}`,
      kind: 'order_ready',
      title: 'Pedido listo para entregar',
      body: formatSummaryList(newReadyLabels),
      createdAt: nowIso,
      urgent: true,
    });
  }

  // Station alerts (Kitchen/Bar cancelled or reported waste with reason -> notify Caja & Admin)
  const newStationAlerts = stationAlerts.filter((a) => !prev.stationAlertIds.has(a.id));
  const stationAlertedKitchen = newStationAlerts.some((a) => a.station === 'cocina');
  const stationAlertedBar = newStationAlerts.some((a) => a.station === 'barra');

  const canReceiveStationAlerts =
    permissions.canCharge || permissions.canCajaFull || permissions.isAdmin;
  if (canReceiveStationAlerts) {
    for (const sa of newStationAlerts) {
      if (actorUid && sa.byUid === actorUid) continue;
      const stationLabel = sa.station === 'cocina' ? 'Cocina' : 'Barra';
      const verb = sa.action === 'cancelled' ? 'canceló ítem' : 'reportó dañado / merma';
      const notePart = sa.note ? ` (${sa.note})` : '';
      events.push({
        id: `alt_sa_${sa.id}`,
        kind: sa.action === 'cancelled' ? 'station_cancel' : 'station_waste',
        title: `${stationLabel} ${verb}`,
        body: `${sa.tabName}: ${sa.quantity}× ${sa.itemName} · ${sa.reason}${notePart}`,
        createdAt: sa.createdAt || nowIso,
        urgent: true,
      });
    }
  }

  // Detect items removed from Kitchen/Bar queue by Caja (no station alert emitted)
  if (permissions.canCocinero && !stationAlertedKitchen) {
    const removedKitchen: string[] = [];
    for (const [key, label] of prev.kitchenItemLabels.entries()) {
      if (!next.kitchenItemLabels.has(key) && !next.readyKeys.has(key)) {
        removedKitchen.push(label);
      }
    }
    if (removedKitchen.length > 0) {
      events.push({
        id: `alt_krem_${nowIso}_${removedKitchen.length}`,
        kind: 'caja_removed',
        title: 'Caja quitó ítem de Cocina',
        body: formatSummaryList(removedKitchen),
        createdAt: nowIso,
        urgent: false,
      });
    }
  }

  if (permissions.canBartender && !stationAlertedBar) {
    const removedBar: string[] = [];
    for (const [key, label] of prev.barItemLabels.entries()) {
      if (!next.barItemLabels.has(key) && !next.readyKeys.has(key)) {
        removedBar.push(label);
      }
    }
    if (removedBar.length > 0) {
      events.push({
        id: `alt_brem_${nowIso}_${removedBar.length}`,
        kind: 'caja_removed',
        title: 'Caja quitó ítem de Barra',
        body: formatSummaryList(removedBar),
        createdAt: nowIso,
        urgent: false,
      });
    }
  }

  const newlyDisabledNames: string[] = [];
  for (const p of products) {
    if (next.disabledProductIds.has(p.id) && !prev.disabledProductIds.has(p.id)) {
      newlyDisabledNames.push(p.nombre);
    }
  }
  for (const s of stockItems) {
    if (next.disabledStockIds.has(s.id) && !prev.disabledStockIds.has(s.id)) {
      newlyDisabledNames.push(s.nombre);
    }
  }

  if (newlyDisabledNames.length > 0) {
    events.push({
      id: `alt_off_${nowIso}_${newlyDisabledNames.length}`,
      kind: 'item_disabled',
      title: 'Ítem apagado (OFF)',
      body: formatSummaryList(newlyDisabledNames, 4),
      createdAt: nowIso,
      urgent: false,
    });
  }

  const canReceiveLowStock =
    permissions.canCajaFull ||
    permissions.isAdmin ||
    permissions.canManageKitchenStock ||
    permissions.canManageBarStock ||
    permissions.canManageEmpaques;

  if (canReceiveLowStock) {
    const newlyLowLabels: string[] = [];
    for (const p of products) {
      if (next.lowStockProductIds.has(p.id) && !prev.lowStockProductIds.has(p.id)) {
        newlyLowLabels.push(`${p.nombre} (${p.stock})`);
      }
    }
    for (const s of stockItems) {
      if (next.lowStockItemIds.has(s.id) && !prev.lowStockItemIds.has(s.id)) {
        newlyLowLabels.push(`${s.nombre} (${s.stock})`);
      }
    }

    if (newlyLowLabels.length > 0) {
      events.push({
        id: `alt_low_${nowIso}_${newlyLowLabels.length}`,
        kind: 'low_stock',
        title: 'Stock bajo',
        body: formatSummaryList(newlyLowLabels, 4),
        createdAt: nowIso,
        urgent: false,
      });
    }
  }

  if (permissions.canViewBossInbox) {
    const newInboxTitles: string[] = [];
    let anyUrgent = false;
    for (const item of bossInbox) {
      if (next.openInboxIds.has(item.id) && !prev.openInboxIds.has(item.id)) {
        newInboxTitles.push(item.title);
        if (item.urgency === 'urgente') anyUrgent = true;
      }
    }

    if (newInboxTitles.length > 0) {
      events.push({
        id: `alt_inbox_${nowIso}_${newInboxTitles.length}`,
        kind: 'inbox_request',
        title: 'Nuevo aviso al Jefe',
        body: formatSummaryList(newInboxTitles, 3),
        createdAt: nowIso,
        urgent: anyUrgent,
      });
    }
  }

  return events;
}
