import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  countOperationalStaffOnShift,
  DEFAULT_USER_STATIONS,
  getEffectivePermissions,
  isCajaCapableProfile,
  isOperationalStaffOnShift,
  type UserProfile,
} from '../src/types.ts';

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: 'u_test',
    displayName: 'Trabajador',
    status: 'approved',
    onShift: true,
    isOwner: false,
    isAdmin: false,
    stations: { ...DEFAULT_USER_STATIONS },
    createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z',
    ...overrides,
  };
}

describe('getEffectivePermissions — multi-role combinable hats & simulator', () => {
  it('grants full local operational access (without team management) in local fallback mode', () => {
    const p = getEffectivePermissions(null);
    assert.equal(p.canMesero, true);
    assert.equal(p.canBartender, true);
    assert.equal(p.canCocinero, true);
    assert.equal(p.canCharge, true);
    assert.equal(p.canCajaFull, true);
    assert.equal(p.canManageTeam, false);
    assert.equal(p.canToggleProducts, true);
    assert.equal(p.canViewBossInbox, true);
  });

  it('scopes a pure Mesero strictly to table orders without charging or inventory', () => {
    const profile = makeProfile({
      stations: { ...DEFAULT_USER_STATIONS, mesero: true },
    });
    const p = getEffectivePermissions(profile);
    assert.equal(p.canMesero, true);
    assert.equal(p.canCharge, false);
    assert.equal(p.canCajaFull, false);
    assert.equal(p.canBartender, false);
    assert.equal(p.canCocinero, false);
    assert.equal(p.canManageKitchenStock, false);
    assert.equal(p.canManageBarStock, false);
    assert.equal(p.canManageEmpaques, false);
    assert.equal(p.canToggleProducts, false);
    assert.equal(p.canManageTeam, false);
  });

  it('allows Mesero + Cajero Soft to charge without seeing full Caja closure', () => {
    const profile = makeProfile({
      stations: { ...DEFAULT_USER_STATIONS, mesero: true, cajeroSoft: true },
    });
    const p = getEffectivePermissions(profile);
    assert.equal(p.canMesero, true);
    assert.equal(p.canCharge, true);
    assert.equal(p.canCajaFull, false);
    assert.equal(p.canToggleProducts, false);
    assert.equal(p.canViewBossInbox, false);
  });

  it('allows Cajero Full to toggle product availability without team management', () => {
    const profile = makeProfile({
      stations: { ...DEFAULT_USER_STATIONS, cajeroFull: true },
    });
    const p = getEffectivePermissions(profile);
    assert.equal(p.canCajaFull, true);
    assert.equal(p.canToggleProducts, true);
    assert.equal(p.canManageTeam, false);
  });

  it('scopes Cocinero to kitchen queue, kitchen stock, and empaques only', () => {
    const profile = makeProfile({
      stations: { ...DEFAULT_USER_STATIONS, cocinero: true },
    });
    const p = getEffectivePermissions(profile);
    assert.equal(p.canCocinero, true);
    assert.equal(p.canManageKitchenStock, true);
    assert.equal(p.canManageEmpaques, true);
    assert.equal(p.canToggleProducts, true);
    assert.equal(p.canBartender, false);
    assert.equal(p.canManageBarStock, false);
    assert.equal(p.canMesero, false);
    assert.equal(p.canCharge, false);
  });

  it('scopes Bartender to bar queue, bar bottles, and empaques only', () => {
    const profile = makeProfile({
      stations: { ...DEFAULT_USER_STATIONS, bartender: true },
    });
    const p = getEffectivePermissions(profile);
    assert.equal(p.canBartender, true);
    assert.equal(p.canManageBarStock, true);
    assert.equal(p.canManageEmpaques, true);
    assert.equal(p.canToggleProducts, true);
    assert.equal(p.canCocinero, false);
    assert.equal(p.canManageKitchenStock, false);
    assert.equal(p.canMesero, false);
    assert.equal(p.canCharge, false);
  });

  it('combines multiple hats cleanly (Bartender + Mesero + Cajero Soft)', () => {
    const profile = makeProfile({
      stations: { ...DEFAULT_USER_STATIONS, bartender: true, mesero: true, cajeroSoft: true },
    });
    const p = getEffectivePermissions(profile);
    assert.equal(p.canBartender, true);
    assert.equal(p.canMesero, true);
    assert.equal(p.canCharge, true);
    assert.equal(p.canManageBarStock, true);
    assert.equal(p.canManageEmpaques, true);
    assert.equal(p.canToggleProducts, true);
    assert.equal(p.canCajaFull, false);
    assert.equal(p.canCocinero, false);
    assert.equal(p.canManageTeam, false);
  });

  it('enforces Admin PIN lock for non-owner delegated Admins', () => {
    const delegatedAdmin = makeProfile({
      isAdmin: true,
      stations: { ...DEFAULT_USER_STATIONS, bartender: true },
    });

    const locked = getEffectivePermissions(delegatedAdmin, 'actual', false);
    assert.equal(locked.isAdmin, false);
    assert.equal(locked.canManageTeam, false);
    assert.equal(locked.canCajaFull, false);
    assert.equal(locked.canBartender, true);
    assert.equal(locked.canToggleProducts, true);

    const unlocked = getEffectivePermissions(delegatedAdmin, 'actual', true);
    assert.equal(unlocked.isAdmin, true);
    assert.equal(unlocked.canManageTeam, true);
    assert.equal(unlocked.canCajaFull, true);
    assert.equal(unlocked.canToggleProducts, true);
    assert.equal(unlocked.canViewBossInbox, true);
  });

  it('allows Owner/Admin to preview individual role workflows while ignoring preview for non-admins', () => {
    const owner = makeProfile({ isOwner: true, isAdmin: true });
    const cocineroPreview = getEffectivePermissions(owner, 'cocinero', true);
    assert.equal(cocineroPreview.canCocinero, true);
    assert.equal(cocineroPreview.canManageKitchenStock, true);
    assert.equal(cocineroPreview.canToggleProducts, true);
    assert.equal(cocineroPreview.canMesero, false);
    assert.equal(cocineroPreview.canCajaFull, false);
    assert.equal(cocineroPreview.canViewBossInbox, false);

    const cajeroPreview = getEffectivePermissions(owner, 'cajero', true);
    assert.equal(cajeroPreview.canCajaFull, true);
    assert.equal(cajeroPreview.canToggleProducts, true);

    const meseroSoftPreview = getEffectivePermissions(owner, 'mesero_soft', true);
    assert.equal(meseroSoftPreview.canMesero, true);
    assert.equal(meseroSoftPreview.canCharge, true);
    assert.equal(meseroSoftPreview.canCajaFull, false);
    assert.equal(meseroSoftPreview.canToggleProducts, false);

    // Non-admin cannot spoof cajero preview
    const waiter = makeProfile({ stations: { ...DEFAULT_USER_STATIONS, mesero: true } });
    const spoofed = getEffectivePermissions(waiter, 'cajero', true);
    assert.equal(spoofed.canCharge, false);
    assert.equal(spoofed.canCajaFull, false);
    assert.equal(spoofed.canToggleProducts, false);
  });
});

describe('isOperationalStaffOnShift and countOperationalStaffOnShift', () => {
  it('counts only approved operational staff currently on shift', () => {
    const owner = makeProfile({ uid: 'u1', isOwner: true, isAdmin: true, onShift: true });
    const admin = makeProfile({ uid: 'u2', isAdmin: true, onShift: true });
    const pending = makeProfile({ uid: 'u3', status: 'pending', onShift: true });
    const revoked = makeProfile({ uid: 'u4', status: 'revoked', onShift: true });
    const offShift = makeProfile({ uid: 'u5', status: 'approved', onShift: false });
    const activeWaiter = makeProfile({
      uid: 'u6',
      status: 'approved',
      onShift: true,
      stations: { ...DEFAULT_USER_STATIONS, mesero: true },
    });
    const activeCashier = makeProfile({
      uid: 'u7',
      status: 'approved',
      onShift: true,
      stations: { ...DEFAULT_USER_STATIONS, cajeroFull: true },
    });

    assert.equal(isOperationalStaffOnShift(owner), false);
    assert.equal(isOperationalStaffOnShift(admin), false);
    assert.equal(isOperationalStaffOnShift(pending), false);
    assert.equal(isOperationalStaffOnShift(revoked), false);
    assert.equal(isOperationalStaffOnShift(offShift), false);
    assert.equal(isOperationalStaffOnShift(activeWaiter), true);
    assert.equal(isOperationalStaffOnShift(activeCashier), true);

    assert.equal(
      countOperationalStaffOnShift([
        owner,
        admin,
        pending,
        revoked,
        offShift,
        activeWaiter,
        activeCashier,
      ]),
      2,
    );
  });
});

describe('isCajaCapableProfile', () => {
  it('returns true only for approved owner, admin, or cajeroFull profiles', () => {
    const owner = makeProfile({ uid: 'c1', isOwner: true });
    const admin = makeProfile({ uid: 'c2', isAdmin: true });
    const cajeroFull = makeProfile({
      uid: 'c3',
      stations: { ...DEFAULT_USER_STATIONS, cajeroFull: true },
    });
    const mesero = makeProfile({
      uid: 'c4',
      stations: { ...DEFAULT_USER_STATIONS, mesero: true },
    });
    const cocinero = makeProfile({
      uid: 'c5',
      stations: { ...DEFAULT_USER_STATIONS, cocinero: true },
    });
    const bartender = makeProfile({
      uid: 'c6',
      stations: { ...DEFAULT_USER_STATIONS, bartender: true },
    });
    const cajeroSoft = makeProfile({
      uid: 'c7',
      stations: { ...DEFAULT_USER_STATIONS, cajeroSoft: true },
    });
    const pendingCaja = makeProfile({
      uid: 'c8',
      status: 'pending',
      stations: { ...DEFAULT_USER_STATIONS, cajeroFull: true },
    });
    const revokedCaja = makeProfile({
      uid: 'c9',
      status: 'revoked',
      stations: { ...DEFAULT_USER_STATIONS, cajeroFull: true },
    });

    assert.equal(isCajaCapableProfile(owner), true);
    assert.equal(isCajaCapableProfile(admin), true);
    assert.equal(isCajaCapableProfile(cajeroFull), true);

    assert.equal(isCajaCapableProfile(mesero), false);
    assert.equal(isCajaCapableProfile(cocinero), false);
    assert.equal(isCajaCapableProfile(bartender), false);
    assert.equal(isCajaCapableProfile(cajeroSoft), false);
    assert.equal(isCajaCapableProfile(pendingCaja), false);
    assert.equal(isCajaCapableProfile(revokedCaja), false);
  });
});
