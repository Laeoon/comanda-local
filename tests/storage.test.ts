import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeBalancedAllocations } from '../src/data/accounting.ts';
import { validateAndMigrateState } from '../src/data/storage.ts';
import { SCHEMA_VERSION } from '../src/types.ts';
import { getBusinessDayKey } from '../src/utils/format.ts';
import { splitTabItemsByLineKey } from '../src/utils/tabSplit.ts';

describe('normalizeBalancedAllocations rounding edge case', () => {
  it('never drops the final payment channel or its reference/receiptId when prefix rounds up to target', () => {
    const normalized = normalizeBalancedAllocations(
      [
        {
          channelId: 'efectivo_usd',
          amountUsd: 3.34,
          amountBs: 167.0,
          labelSnapshot: 'Efectivo $',
        },
        {
          channelId: 'punto_banesco',
          amountUsd: 3.34,
          amountBs: 167.0,
          labelSnapshot: 'Punto BANESCO',
        },
        {
          channelId: 'vzla_juridico',
          amountUsd: 3.32,
          amountBs: 166.0,
          labelSnapshot: 'Vzla Jurídico',
          reference: '445566',
          receiptId: 'rcpt_keep',
        },
      ],
      6.68,
      334.0,
    );

    assert.equal(normalized.length, 3);
    const last = normalized[2];
    assert.equal(last.channelId, 'vzla_juridico');
    assert.equal(last.reference, '445566');
    assert.equal(last.receiptId, 'rcpt_keep');
    const sumUsd = Math.round(normalized.reduce((s, p) => s + p.amountUsd, 0) * 100) / 100;
    const sumBs = Math.round(normalized.reduce((s, p) => s + p.amountBs, 0) * 100) / 100;
    assert.equal(sumUsd, 6.68);
    assert.equal(sumBs, 334.0);
  });
});

describe('validateAndMigrateState v3 backup round-trip fidelity', () => {
  it('preserves v3 settings, closed tab metadata, noteSummary, payment references/receipts, cash fund close stamps, and cutoff up to 23', () => {
    const raw = {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: '2026-12-25T20:00:00.000Z',
      settings: {
        bcvRate: 55.5,
        bcvUpdatedAt: '2026-12-25T18:00:00.000Z',
        businessName: 'Bar Prueba',
        theme: 'caribe_dark',
        paymentChannels: [],
        defaultCashFund: { usd: 20, bs: 500 },
        shiftCutoffHour: 18,
        defaultDeliveryFeeUsd: 3.5,
        adminPin: '4321',
      },
      products: [],
      openTabs: [],
      closedTabs: [
        {
          id: 'sale_v3',
          nombre: 'Mesa 7',
          serviceType: 'delivery',
          deliveryFeeUsd: 3.5,
          closedAt: '2026-12-25T19:00:00.000Z',
          dayKey: '2026-12-25',
          bcvRateSnapshot: 55.5,
          status: 'paid',
          payments: [
            {
              channelId: 'vzla_juridico',
              amountUsd: 13.5,
              amountBs: 749.25,
              labelSnapshot: 'Vzla Jurídico',
              reference: '987654',
              receiptId: 'rcpt_xyz',
            },
          ],
          tipUsd: 1,
          tipBs: 55.5,
          tipChannelId: 'vzla_juridico',
          closedByUid: 'uid_cajero_1',
          closedByName: 'Ana',
          totalUsd: 13.5,
          totalBs: 749.25,
          items: [
            {
              productId: 'p_burger',
              nombre: 'Burger',
              cantidad: 1,
              precioUnitarioUsd: 10,
              subtotalUsd: 10,
              subtotalBs: 555,
              noteSummary: 'Sin cebolla · +Tocineta',
            },
          ],
        },
      ],
      cashFundsByDay: {
        '2026-12-25': {
          usd: 20,
          bs: 500,
          closedAt: '2026-12-25T23:59:00.000Z',
          closedByName: 'Jefe',
        },
      },
      activeTabId: null,
    };

    const res = validateAndMigrateState(raw);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(res.state.settings.shiftCutoffHour, 18);
    assert.equal(res.state.settings.defaultDeliveryFeeUsd, 3.5);
    assert.equal(res.state.settings.adminPin, '4321');

    const tab = res.state.closedTabs[0];
    assert.equal(tab.serviceType, 'delivery');
    assert.equal(tab.deliveryFeeUsd, 3.5);
    assert.equal(tab.closedByUid, 'uid_cajero_1');
    assert.equal(tab.closedByName, 'Ana');
    assert.equal(tab.items[0].noteSummary, 'Sin cebolla · +Tocineta');
    assert.equal(tab.payments[0].reference, '987654');
    assert.equal(tab.payments[0].receiptId, 'rcpt_xyz');

    const fund = res.state.cashFundsByDay['2026-12-25'];
    assert.equal(fund.closedAt, '2026-12-25T23:59:00.000Z');
    assert.equal(fund.closedByName, 'Jefe');

    // getBusinessDayKey honors cutoff hours > 12 (aligned with firestore.rules 0..23)
    const lateAfternoon = new Date(2026, 11, 25, 16, 0, 0);
    assert.equal(getBusinessDayKey(lateAfternoon, 18), '2026-12-24');
  });
});

describe('splitTabItemsByLineKey', () => {
  it('moves exact quantities from the chosen modifier line when two lines share productId', () => {
    const items = [
      {
        lineId: 'line_a',
        productId: 'p_burger',
        nombre: 'Burger',
        precioUsd: 8,
        cantidad: 2,
        removed: ['cebolla'],
      },
      {
        lineId: 'line_b',
        productId: 'p_burger',
        nombre: 'Burger',
        precioUsd: 10,
        cantidad: 3,
        extras: [{ id: 'ex_bacon', label: 'Tocineta', priceUsd: 2 }],
      },
    ];

    const result = splitTabItemsByLineKey(items, [{ lineKey: 'line_b', quantity: 2 }]);
    assert.equal(result.totalMoved, 2);
    assert.equal(result.movedItems.length, 1);
    assert.equal(result.movedItems[0].lineId, 'line_b');
    assert.equal(result.movedItems[0].cantidad, 2);
    assert.equal(result.movedItems[0].extras?.[0]?.label, 'Tocineta');

    assert.equal(result.nextSourceItems.length, 2);
    assert.equal(result.nextSourceItems[0].lineId, 'line_a');
    assert.equal(result.nextSourceItems[0].cantidad, 2);
    assert.equal(result.nextSourceItems[1].lineId, 'line_b');
    assert.equal(result.nextSourceItems[1].cantidad, 1);
  });

  it('supports fallback productId_idx lineKey when legacy items have no lineId', () => {
    const items = [
      { productId: 'p_beer', nombre: 'Polar', precioUsd: 2, cantidad: 4 },
      { productId: 'p_beer', nombre: 'Polar', precioUsd: 2, cantidad: 2, note: 'Bien fría' },
    ];
    const result = splitTabItemsByLineKey(items, [{ lineKey: 'p_beer_1', quantity: 1 }]);
    assert.equal(result.totalMoved, 1);
    assert.equal(result.movedItems[0].note, 'Bien fría');
    assert.equal(result.nextSourceItems[0].cantidad, 4);
    assert.equal(result.nextSourceItems[1].cantidad, 1);
  });
});

describe('validateAndMigrateState product public menu curation fields', () => {
  it('preserves description, showInPublicMenu, and clamped sortOrder on products', () => {
    const raw = {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: '2026-12-30T20:00:00.000Z',
      settings: {
        bcvRate: 55.5,
        bcvUpdatedAt: '2026-12-30T18:00:00.000Z',
        businessName: 'PLAY · CAFÉ',
        theme: 'caribe_dark',
        paymentChannels: [],
        defaultCashFund: { usd: 20, bs: 500 },
        shiftCutoffHour: 6,
      },
      products: [
        {
          id: 'prod_mani',
          nombre: 'Maní',
          categoria: 'Otros',
          precioUsd: 2,
          stock: 10,
          stockMinimo: 2,
          usageCount: 3,
          available: true,
          showInPublicMenu: false,
          sortOrder: 40,
          description: '  Salado por aparte  ',
        },
        {
          id: 'prod_clamp',
          nombre: 'Especial',
          categoria: 'Otros',
          precioUsd: 5,
          stock: 5,
          stockMinimo: 1,
          usageCount: 0,
          sortOrder: 12000,
        },
      ],
      openTabs: [],
      closedTabs: [],
      cashFundsByDay: {},
      activeTabId: null,
    };

    const res = validateAndMigrateState(raw);
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.state.products[0].showInPublicMenu, false);
    assert.equal(res.state.products[0].sortOrder, 40);
    assert.equal(res.state.products[0].description, 'Salado por aparte');
    assert.equal(res.state.products[1].sortOrder, 9999);
    assert.equal('showInPublicMenu' in res.state.products[1], false);
  });
});
