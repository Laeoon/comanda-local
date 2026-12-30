import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildAlertSnapshot, diffAlertSnapshots } from '../src/utils/alerts.ts';
import { getEffectivePermissions, type OpenTab, type StationAlert, type UserProfile } from '../src/types.ts';

const NOW = '2026-12-30T18:00:00.000Z';

function makeProfile(stations: Partial<UserProfile['stations']>, isAdmin = false): UserProfile {
  return {
    uid: isAdmin ? 'u_admin' : 'u_staff',
    displayName: isAdmin ? 'Admin' : 'Staff',
    status: 'approved',
    onShift: true,
    isOwner: false,
    isAdmin,
    stations: {
      mesero: false,
      bartender: false,
      cocinero: false,
      cajeroSoft: false,
      cajeroFull: false,
      ...stations,
    },
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('Bidirectional station alerts (Caja <-> Cocina & Barra)', () => {
  it('notifies Caja when Cocina cancels or Barra reports waste with reason, skipping the actor', () => {
    const cajaPerms = getEffectivePermissions(makeProfile({ cajeroFull: true }), 'actual', false);
    const prev = buildAlertSnapshot([], [], [], [], []);
    const stationAlerts: StationAlert[] = [
      {
        id: 'sa_1',
        dayKey: '2026-12-30',
        station: 'cocina',
        action: 'cancelled',
        tabId: 'tab_1',
        tabName: 'Mesa 3',
        itemName: 'Hamburguesa Hot Candy',
        quantity: 1,
        reason: 'Sin ingrediente',
        note: 'No queda pan brioche',
        byUid: 'u_cook',
        byName: 'Chef',
        createdAt: NOW,
      },
      {
        id: 'sa_2',
        dayKey: '2026-12-30',
        station: 'barra',
        action: 'waste',
        tabId: 'tab_2',
        tabName: 'Barra 1',
        itemName: 'Mojito',
        quantity: 1,
        reason: 'Error de preparación',
        byUid: 'u_bar',
        byName: 'Bartender',
        createdAt: NOW,
      },
      {
        id: 'sa_self',
        dayKey: '2026-12-30',
        station: 'barra',
        action: 'cancelled',
        tabId: 'tab_2',
        tabName: 'Barra 1',
        itemName: 'Polar Light',
        quantity: 1,
        reason: 'Cliente canceló',
        byUid: 'u_caja',
        byName: 'Caja',
        createdAt: NOW,
      },
    ];
    const next = buildAlertSnapshot([], [], [], [], stationAlerts);
    const events = diffAlertSnapshots({
      prev,
      next,
      openTabs: [],
      products: [],
      stockItems: [],
      bossInbox: [],
      stationAlerts,
      permissions: cajaPerms,
      actorUid: 'u_caja',
      nowIso: NOW,
    });

    assert.equal(events.length, 2);
    assert.equal(events[0].kind, 'station_cancel');
    assert.equal(events[0].urgent, true);
    assert.match(events[0].body, /Sin ingrediente/);
    assert.match(events[0].body, /No queda pan brioche/);
    assert.equal(events[1].kind, 'station_waste');
    assert.match(events[1].title, /Barra/);
    assert.match(events[1].body, /Error de preparación/);
  });

  it('notifies Cocina and Barra when Caja removes a queued item without a station alert', () => {
    const cookPerms = getEffectivePermissions(makeProfile({ cocinero: true }), 'actual', false);
    const openBefore: OpenTab[] = [
      {
        id: 'tab_1',
        nombre: 'Mesa 4',
        createdAt: NOW,
        updatedAt: NOW,
        items: [
          {
            lineId: 'l_burger',
            productId: 'prod_burger_premium',
            nombre: 'Hamburguesa Premium',
            precioUsd: 8,
            cantidad: 1,
            station: 'cocina',
            prepStatus: 'preparing',
            orderedAt: NOW,
          },
        ],
      },
    ];
    const openAfter: OpenTab[] = [
      {
        id: 'tab_1',
        nombre: 'Mesa 4',
        createdAt: NOW,
        updatedAt: NOW,
        items: [],
      },
    ];

    const prev = buildAlertSnapshot(openBefore, [], [], [], []);
    const next = buildAlertSnapshot(openAfter, [], [], [], []);
    const events = diffAlertSnapshots({
      prev,
      next,
      openTabs: openAfter,
      products: [],
      stockItems: [],
      bossInbox: [],
      stationAlerts: [],
      permissions: cookPerms,
      actorUid: 'u_cook',
      nowIso: NOW,
    });

    assert.equal(events.length, 1);
    assert.equal(events[0].kind, 'caja_removed');
    assert.match(events[0].body, /Hamburguesa Premium/);
  });
});
