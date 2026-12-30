import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canWaiterAddProductAfterFirstRound,
  DEFAULT_USER_STATIONS,
  getEffectivePermissions,
  isPureWaiter,
  type UserProfile,
} from '../src/types.ts';

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: 'u_waiter',
    displayName: 'Mesero',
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

describe('Hybrid waiter role (isPureWaiter & post-first-round additions)', () => {
  it('identifies pure mesero as restricted after first round while leaving mesero+cajeroSoft unrestricted', () => {
    const pureWaiterPerms = getEffectivePermissions(
      makeProfile({ stations: { ...DEFAULT_USER_STATIONS, mesero: true } }),
    );
    assert.equal(isPureWaiter(pureWaiterPerms), true);

    const waiterCashierSoftPerms = getEffectivePermissions(
      makeProfile({ stations: { ...DEFAULT_USER_STATIONS, mesero: true, cajeroSoft: true } }),
    );
    assert.equal(isPureWaiter(waiterCashierSoftPerms), false);
    assert.equal(waiterCashierSoftPerms.canCharge, true);
    assert.equal(waiterCashierSoftPerms.canCajaFull, false);

    const ownerPerms = getEffectivePermissions(makeProfile({ isOwner: true, isAdmin: true }));
    assert.equal(isPureWaiter(ownerPerms), false);
  });

  it('allows pure waiter after first round to add only quick beers and tobos', () => {
    assert.equal(canWaiterAddProductAfterFirstRound({ isQuickBeer: true }), true);
    assert.equal(canWaiterAddProductAfterFirstRound({ isTobo: true }), true);
    assert.equal(canWaiterAddProductAfterFirstRound({ isQuickBeer: false, isTobo: false }), false);
    assert.equal(canWaiterAddProductAfterFirstRound({}), false);
  });
});
