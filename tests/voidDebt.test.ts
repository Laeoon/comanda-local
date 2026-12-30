import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeClosureSummary,
  computeShiftInsights,
  extractJuridicoPayments,
} from '../src/data/accounting.ts';
import { serializeBackup, validateAndMigrateState } from '../src/data/storage.ts';
import type { AppState, ClosedTab } from '../src/types.ts';
import { createDefaultPaymentChannels, SCHEMA_VERSION } from '../src/types.ts';

describe('Voided Debts (status: "voided") — Zero Caja Impact & Backup Fidelity', () => {
  const channels = createDefaultPaymentChannels();

  const paidTab: ClosedTab = {
    id: 'tab_paid_1',
    nombre: 'Mesa 1',
    closedAt: '2026-12-29T21:00:00.000Z',
    dayKey: '2026-12-29',
    bcvRateSnapshot: 500,
    status: 'paid',
    payments: [
      {
        channelId: 'punto_bancamiga',
        amountUsd: 20,
        amountBs: 10000,
        labelSnapshot: 'Punto BANCAMIGA',
      },
    ],
    tipUsd: 2,
    tipBs: 1000,
    tipChannelId: 'efectivo_usd',
    totalUsd: 20,
    totalBs: 10000,
    items: [
      {
        productId: 'prod_1',
        nombre: 'Hamburguesa',
        cantidad: 2,
        precioUnitarioUsd: 10,
        subtotalUsd: 20,
        subtotalBs: 10000,
      },
    ],
  };

  const activeDebtTab: ClosedTab = {
    id: 'tab_debt_1',
    nombre: 'Mesa 2',
    closedAt: '2026-12-29T21:30:00.000Z',
    dayKey: '2026-12-29',
    bcvRateSnapshot: 500,
    status: 'debt',
    payments: [],
    tipUsd: 0,
    tipBs: 0,
    debtNote: 'Paga mañana',
    totalUsd: 15,
    totalBs: 7500,
    items: [
      {
        productId: 'prod_2',
        nombre: 'Polar Pilsen',
        cantidad: 5,
        precioUnitarioUsd: 3,
        subtotalUsd: 15,
        subtotalBs: 7500,
      },
    ],
  };

  const voidedDebtTab: ClosedTab = {
    id: 'tab_voided_1',
    nombre: 'Mesa 3 (Anulada)',
    closedAt: '2026-12-29T22:00:00.000Z',
    dayKey: '2026-12-29',
    bcvRateSnapshot: 500,
    status: 'voided',
    payments: [],
    tipUsd: 0,
    tipBs: 0,
    debtNote: 'Cliente amigo',
    voidReason: 'Cobrada por gerencia',
    voidNote: 'Transferido directo al dueño',
    voidedAt: '2026-12-29T23:15:00.000Z',
    voidedByUid: 'admin_1',
    voidedByName: 'Leo',
    totalUsd: 50,
    totalBs: 25000,
    items: [
      {
        productId: 'prod_3',
        nombre: 'Servicio Ron',
        cantidad: 1,
        precioUnitarioUsd: 50,
        subtotalUsd: 50,
        subtotalBs: 25000,
      },
    ],
  };

  it('excludes voided debts completely from Fondo Caja, Total Cobrado, Deuda, Total Ventas, Propinas, and units', () => {
    const baseSummary = computeClosureSummary([paidTab, activeDebtTab], channels, {
      usd: 11,
      bs: 1100,
    });
    const summaryWithVoid = computeClosureSummary(
      [paidTab, activeDebtTab, voidedDebtTab],
      channels,
      { usd: 11, bs: 1100 },
    );

    assert.deepEqual(summaryWithVoid.cashFund, { usd: 11, bs: 1100 });
    assert.deepEqual(summaryWithVoid.totalCobrado, baseSummary.totalCobrado);
    assert.deepEqual(summaryWithVoid.deuda, baseSummary.deuda);
    assert.deepEqual(summaryWithVoid.totalVentas, baseSummary.totalVentas);
    assert.deepEqual(summaryWithVoid.propinas, baseSummary.propinas);
    assert.equal(summaryWithVoid.totalUnits, baseSummary.totalUnits);
    assert.equal(summaryWithVoid.avgTicketUsd, baseSummary.avgTicketUsd);
    assert.equal(summaryWithVoid.deuda.count, 1);
    assert.equal(summaryWithVoid.totalVentas.usd, 35);
    assert.equal(summaryWithVoid.totalVentas.bs, 17500);
  });

  it('excludes voided debts from ShiftInsights and extractJuridicoPayments', () => {
    const baseInsights = computeShiftInsights([paidTab, activeDebtTab]);
    const insightsWithVoid = computeShiftInsights([paidTab, activeDebtTab, voidedDebtTab]);

    assert.deepEqual(insightsWithVoid, baseInsights);
    assert.equal(insightsWithVoid.totalTickets, 2);
    assert.equal(insightsWithVoid.totalUnits, 7);

    const onlyVoidInsights = computeShiftInsights([voidedDebtTab]);
    assert.equal(onlyVoidInsights.totalTickets, 0);
    assert.equal(onlyVoidInsights.totalUnits, 0);
    assert.equal(onlyVoidInsights.avgTicketUsd, 0);

    const jurEntries = extractJuridicoPayments([voidedDebtTab], channels);
    assert.equal(jurEntries.length, 0);
  });

  it('preserves status "voided" and void metadata through backup serialize and validateAndMigrateState round-trip', () => {
    const state: AppState = {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: '2026-12-29T23:20:00.000Z',
      settings: {
        bcvRate: 500,
        bcvUpdatedAt: '2026-12-29T20:00:00.000Z',
        businessName: 'PLAY · CAFÉ',
        theme: 'caribe_dark',
        paymentChannels: channels,
        defaultCashFund: { usd: 11, bs: 1100 },
        shiftCutoffHour: 6,
      },
      products: [],
      openTabs: [],
      closedTabs: [paidTab, voidedDebtTab],
      cashFundsByDay: { '2026-12-29': { usd: 11, bs: 1100 } },
      activeTabId: null,
    };

    const rawJson = serializeBackup(state);
    const parsed = JSON.parse(rawJson) as unknown;
    const migrated = validateAndMigrateState(parsed);

    assert.equal(migrated.ok, true);
    if (!migrated.ok) return;

    const restoredVoid = migrated.state.closedTabs.find((t) => t.id === 'tab_voided_1');
    assert.ok(restoredVoid);
    assert.equal(restoredVoid.status, 'voided');
    assert.deepEqual(restoredVoid.payments, []);
    assert.equal(restoredVoid.tipUsd, 0);
    assert.equal(restoredVoid.tipBs, 0);
    assert.equal(restoredVoid.voidReason, 'Cobrada por gerencia');
    assert.equal(restoredVoid.voidNote, 'Transferido directo al dueño');
    assert.equal(restoredVoid.voidedAt, '2026-12-29T23:15:00.000Z');
    assert.equal(restoredVoid.voidedByUid, 'admin_1');
    assert.equal(restoredVoid.voidedByName, 'Leo');
  });
});
