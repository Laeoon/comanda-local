import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeShiftInsights,
  formatWhatsAppInsightsText,
} from '../src/data/accounting.ts';
import type { ClosedTab } from '../src/types.ts';

function makeTab(overrides: Partial<ClosedTab>): ClosedTab {
  return {
    id: overrides.id ?? 't1',
    nombre: overrides.nombre ?? 'Mesa 1',
    closedAt: overrides.closedAt ?? new Date(2026, 11, 25, 21, 15, 0).toISOString(),
    dayKey: overrides.dayKey ?? '2026-12-25',
    bcvRateSnapshot: overrides.bcvRateSnapshot ?? 50,
    status: overrides.status ?? 'paid',
    payments: overrides.payments ?? [],
    tipUsd: overrides.tipUsd ?? 0,
    tipBs: overrides.tipBs ?? 0,
    totalUsd: overrides.totalUsd ?? 0,
    totalBs: overrides.totalBs ?? 0,
    items: overrides.items ?? [],
    ...(overrides.kind ? { kind: overrides.kind } : {}),
  };
}

describe('computeShiftInsights and formatWhatsAppInsightsText', () => {
  it('returns zeros, null peakHourLabel, and empty topProducts when there are no tabs', () => {
    const insights = computeShiftInsights([]);
    assert.equal(insights.totalTickets, 0);
    assert.equal(insights.paidCount, 0);
    assert.equal(insights.debtCount, 0);
    assert.equal(insights.detailedCount, 0);
    assert.equal(insights.totalUnits, 0);
    assert.equal(insights.avgTicketUsd, 0);
    assert.equal(insights.avgTicketBs, 0);
    assert.equal(insights.peakHourLabel, null);
    assert.deepEqual(insights.topProducts, []);
  });

  it('computes averages, peak hour, detailed count, and top 5 products sorted by qty then revenue', () => {
    const tabs: ClosedTab[] = [
      makeTab({
        id: 'a',
        closedAt: new Date(2026, 11, 25, 21, 10, 0).toISOString(),
        totalUsd: 20,
        totalBs: 1000,
        items: [
          { productId: 'p1', nombre: 'Polar', cantidad: 4, precioUnitarioUsd: 2, subtotalUsd: 8, subtotalBs: 400 },
          { productId: 'p2', nombre: 'Burger', cantidad: 1, precioUnitarioUsd: 12, subtotalUsd: 12, subtotalBs: 600 },
        ],
      }),
      makeTab({
        id: 'b',
        kind: 'detallado',
        closedAt: new Date(2026, 11, 25, 21, 45, 0).toISOString(),
        totalUsd: 10,
        totalBs: 500,
        items: [
          { productId: 'p1', nombre: 'Polar', cantidad: 2, precioUnitarioUsd: 2, subtotalUsd: 4, subtotalBs: 200 },
          { productId: 'p3', nombre: 'Papas', cantidad: 1, precioUnitarioUsd: 6, subtotalUsd: 6, subtotalBs: 300 },
        ],
      }),
      makeTab({
        id: 'c',
        status: 'debt',
        closedAt: new Date(2026, 11, 25, 22, 5, 0).toISOString(),
        totalUsd: 30,
        totalBs: 1500,
        items: [
          { productId: 'p4', nombre: 'Ron', cantidad: 1, precioUnitarioUsd: 20, subtotalUsd: 20, subtotalBs: 1000 },
          { productId: 'p5', nombre: 'Hielo', cantidad: 1, precioUnitarioUsd: 5, subtotalUsd: 5, subtotalBs: 250 },
          { productId: 'p6', nombre: 'Café', cantidad: 1, precioUnitarioUsd: 5, subtotalUsd: 5, subtotalBs: 250 },
        ],
      }),
    ];

    const insights = computeShiftInsights(tabs);
    assert.equal(insights.totalTickets, 3);
    assert.equal(insights.paidCount, 2);
    assert.equal(insights.debtCount, 1);
    assert.equal(insights.detailedCount, 1);
    assert.equal(insights.totalUnits, 11);
    assert.equal(insights.avgTicketUsd, 20);
    assert.equal(insights.avgTicketBs, 1000);
    assert.equal(insights.peakHourLabel, '9:00 PM – 10:00 PM');

    assert.equal(insights.topProducts.length, 5);
    assert.equal(insights.topProducts[0].nombre, 'Polar');
    assert.equal(insights.topProducts[0].quantity, 6);
    assert.equal(insights.topProducts[1].nombre, 'Ron'); // qty 1, revenue $20 wins tie over Burger ($12)
    assert.equal(insights.topProducts[2].nombre, 'Burger'); // qty 1, $12
    assert.equal(insights.topProducts[3].nombre, 'Papas'); // qty 1, $6

    const text = formatWhatsAppInsightsText({
      businessName: 'Tasca Caribe',
      periodLabel: 'Turno (vie, 25 dic.)',
      insights,
    });
    assert.match(text, /Tasca Caribe/);
    assert.match(text, /\$20\.00/);
    assert.match(text, /9:00 PM – 10:00 PM/);
    assert.match(text, /6× Polar/);
  });
});
