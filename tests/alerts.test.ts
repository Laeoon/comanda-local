import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_USER_STATIONS,
  getEffectivePermissions,
  type BossInboxItem,
  type OpenTab,
  type Product,
  type StockItem,
  type UserProfile,
} from '../src/types.ts';
import {
  buildAlertSnapshot,
  DESKTOP_NOTIFICATION_AUTO_CLOSE_MS,
  diffAlertSnapshots,
  getNotificationAutoCloseMs,
  isDesktopViewport,
} from '../src/utils/alerts.ts';

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: 'u_alert',
    displayName: 'Staff',
    status: 'approved',
    onShift: true,
    isOwner: false,
    isAdmin: false,
    stations: { ...DEFAULT_USER_STATIONS },
    createdAt: '2026-12-30T00:00:00.000Z',
    updatedAt: '2026-12-30T00:00:00.000Z',
    ...overrides,
  };
}

const BASE_PRODUCTS: Product[] = [
  {
    id: 'p_burger',
    nombre: 'Hamburguesa Premium',
    categoria: 'Hamburguesas',
    precioUsd: 8,
    stock: 10,
    stockMinimo: 4,
    usageCount: 0,
    available: true,
    station: 'cocina',
  },
  {
    id: 'p_mojito',
    nombre: 'Mojito',
    categoria: 'Cócteles',
    precioUsd: 3.5,
    stock: 10,
    stockMinimo: 3,
    usageCount: 0,
    available: true,
    station: 'barra',
  },
];

const BASE_STOCK: StockItem[] = [
  {
    id: 's_limon',
    area: 'botellas',
    nombre: 'Limón',
    unidad: 'uds',
    stock: 10,
    stockMinimo: 3,
    available: true,
    updatedAt: '2026-12-30T00:00:00.000Z',
  },
];

describe('Viewport & PC notification auto-close helpers', () => {
  it('detects desktop only when width >= 960 and pointer is not coarse', () => {
    assert.equal(isDesktopViewport(1280, false), true);
    assert.equal(isDesktopViewport(960, false), true);
    assert.equal(isDesktopViewport(1024, true), false);
    assert.equal(isDesktopViewport(390, true), false);
  });

  it('auto-closes PC notifications after 5 seconds and keeps mobile persistent', () => {
    assert.equal(DESKTOP_NOTIFICATION_AUTO_CLOSE_MS, 5000);
    assert.equal(getNotificationAutoCloseMs(true), 5000);
    assert.equal(getNotificationAutoCloseMs(false), null);
  });
});

describe('diffAlertSnapshots — role-scoped live alerts', () => {
  const nowIso = '2026-12-30T15:00:00.000Z';

  it('routes kitchen orders only to Cocinero and bar orders only to Bartender', () => {
    const prev = buildAlertSnapshot([], BASE_PRODUCTS, BASE_STOCK, []);
    const nextTabs: OpenTab[] = [
      {
        id: 't1',
        nombre: 'Mesa 1',
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          {
            lineId: 'l1',
            productId: 'p_burger',
            nombre: 'Hamburguesa Premium',
            precioUsd: 8,
            cantidad: 1,
            station: 'cocina',
            prepStatus: 'pending',
            orderedAt: nowIso,
          },
          {
            lineId: 'l2',
            productId: 'p_mojito',
            nombre: 'Mojito',
            precioUsd: 3.5,
            cantidad: 2,
            station: 'barra',
            prepStatus: 'pending',
            orderedAt: nowIso,
          },
        ],
      },
    ];
    const next = buildAlertSnapshot(nextTabs, BASE_PRODUCTS, BASE_STOCK, []);

    const cookPerms = getEffectivePermissions(
      makeProfile({ stations: { ...DEFAULT_USER_STATIONS, cocinero: true } }),
    );
    const barPerms = getEffectivePermissions(
      makeProfile({ stations: { ...DEFAULT_USER_STATIONS, bartender: true } }),
    );
    const cajaPerms = getEffectivePermissions(
      makeProfile({ stations: { ...DEFAULT_USER_STATIONS, cajeroFull: true } }),
    );

    const cookEvents = diffAlertSnapshots({
      prev,
      next,
      openTabs: nextTabs,
      products: BASE_PRODUCTS,
      stockItems: BASE_STOCK,
      bossInbox: [],
      permissions: cookPerms,
      nowIso,
    });
    assert.deepEqual(cookEvents.map((e) => e.kind), ['order_kitchen']);

    const barEvents = diffAlertSnapshots({
      prev,
      next,
      openTabs: nextTabs,
      products: BASE_PRODUCTS,
      stockItems: BASE_STOCK,
      bossInbox: [],
      permissions: barPerms,
      nowIso,
    });
    assert.deepEqual(barEvents.map((e) => e.kind), ['order_bar']);

    const cajaEvents = diffAlertSnapshots({
      prev,
      next,
      openTabs: nextTabs,
      products: BASE_PRODUCTS,
      stockItems: BASE_STOCK,
      bossInbox: [],
      permissions: cajaPerms,
      nowIso,
    });
    assert.deepEqual(cajaEvents, []);
  });

  it('notifies Caja when an item is turned OFF or enters low stock, without re-emitting unchanged low stock', () => {
    const prev = buildAlertSnapshot([], BASE_PRODUCTS, BASE_STOCK, []);
    const nextProducts: Product[] = [
      { ...BASE_PRODUCTS[0], stock: 2 },
      { ...BASE_PRODUCTS[1], available: false },
    ];
    const nextStock: StockItem[] = [{ ...BASE_STOCK[0], available: false }];
    const next = buildAlertSnapshot([], nextProducts, nextStock, []);

    const cajaPerms = getEffectivePermissions(
      makeProfile({ stations: { ...DEFAULT_USER_STATIONS, cajeroFull: true } }),
    );
    const events = diffAlertSnapshots({
      prev,
      next,
      openTabs: [],
      products: nextProducts,
      stockItems: nextStock,
      bossInbox: [],
      permissions: cajaPerms,
      nowIso,
    });
    assert.deepEqual(events.map((e) => e.kind), ['item_disabled', 'low_stock']);
    assert.match(events[0].body, /Mojito/);
    assert.match(events[0].body, /Limón/);
    assert.match(events[1].body, /Hamburguesa Premium \(2\)/);

    const repeat = diffAlertSnapshots({
      prev: next,
      next,
      openTabs: [],
      products: nextProducts,
      stockItems: nextStock,
      bossInbox: [],
      permissions: cajaPerms,
      nowIso,
    });
    assert.deepEqual(repeat, []);
  });

  it('sends order_ready to Mesero/Caja and inbox_request only to Boss/Admin', () => {
    const prev = buildAlertSnapshot([], BASE_PRODUCTS, BASE_STOCK, []);
    const readyTabs: OpenTab[] = [
      {
        id: 't1',
        nombre: 'Mesa 4',
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          {
            lineId: 'l1',
            productId: 'p_burger',
            nombre: 'Hamburguesa Premium',
            precioUsd: 8,
            cantidad: 1,
            station: 'cocina',
            prepStatus: 'ready',
            orderedAt: nowIso,
          },
        ],
      },
    ];
    const inbox: BossInboxItem[] = [
      {
        id: 'inb_1',
        dayKey: '2026-12-30',
        fromUid: 'u1',
        fromName: 'Cocina',
        fromArea: 'cocina',
        title: 'Falta hielo',
        urgency: 'urgente',
        status: 'open',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    const next = buildAlertSnapshot(readyTabs, BASE_PRODUCTS, BASE_STOCK, inbox);

    const waiterEvents = diffAlertSnapshots({
      prev,
      next,
      openTabs: readyTabs,
      products: BASE_PRODUCTS,
      stockItems: BASE_STOCK,
      bossInbox: inbox,
      permissions: getEffectivePermissions(
        makeProfile({ stations: { ...DEFAULT_USER_STATIONS, mesero: true } }),
      ),
      nowIso,
    });
    assert.deepEqual(waiterEvents.map((e) => e.kind), ['order_ready']);

    const ownerEvents = diffAlertSnapshots({
      prev,
      next,
      openTabs: readyTabs,
      products: BASE_PRODUCTS,
      stockItems: BASE_STOCK,
      bossInbox: inbox,
      permissions: getEffectivePermissions(makeProfile({ isOwner: true, isAdmin: true })),
      nowIso,
    });
    assert.deepEqual(ownerEvents.map((e) => e.kind), ['order_ready', 'inbox_request']);
    assert.equal(ownerEvents[1].urgent, true);
  });
});
