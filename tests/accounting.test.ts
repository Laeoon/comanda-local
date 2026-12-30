import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAllocationFromNativeAmount,
  computeCashChange,
  computeClosureSummary,
  evaluateMixedPaymentBalance,
  extractJuridicoPayments,
  formatWhatsAppClosureText,
  formatWhatsAppTabText,
  MAX_MIXED_PAYMENT_CHANNELS,
  normalizeBalancedAllocations,
  updateClosedTabPayments,
} from '../src/data/accounting.ts';
import { validateAndMigrateState } from '../src/data/storage.ts';
import type { ClosedTab } from '../src/types.ts';
import {
  CANONICAL_PAYMENT_CHANNELS,
  createDefaultPaymentChannels,
  SCHEMA_VERSION,
} from '../src/types.ts';
import { getBusinessDayKey, getPreviousDayKey } from '../src/utils/format.ts';

describe('Schema migration v1 -> v2 (validateAndMigrateState)', () => {
  it('migrates v1 state to v2 preserving inventory, open tabs, and immutable closed snapshots', () => {
    const legacyV1 = {
      schemaVersion: 1,
      updatedAt: '2026-12-20T22:00:00.000Z',
      settings: {
        bcvRate: 60.0,
        bcvUpdatedAt: '2026-12-20T20:00:00.000Z',
        businessName: 'Tasca Caribe',
      },
      products: [
        {
          id: 'prod_polar',
          nombre: 'Cerveza Polar Pilsen',
          categoria: 'Cervezas',
          precioUsd: 1.5,
          stock: 42,
          stockMinimo: 10,
          usageCount: 25,
        },
      ],
      openTabs: [
        {
          id: 'tab_1',
          nombre: 'Mesa 4',
          createdAt: '2026-12-20T21:00:00.000Z',
          updatedAt: '2026-12-20T21:15:00.000Z',
          items: [
            {
              productId: 'prod_polar',
              nombre: 'Cerveza Polar Pilsen',
              precioUsd: 1.5,
              cantidad: 3,
            },
          ],
        },
      ],
      closedTabs: [
        {
          id: 'sale_pm',
          nombre: 'Mesa 1',
          closedAt: '2026-12-19T23:10:00.000Z',
          dayKey: '2026-12-19',
          bcvRateSnapshot: 52.4,
          paymentMethod: 'pago_movil',
          totalUsd: 10.0,
          totalBs: 524.0,
          items: [
            {
              productId: 'prod_polar',
              nombre: 'Cerveza Polar Pilsen',
              cantidad: 2,
              precioUnitarioUsd: 5.0,
              subtotalUsd: 10.0,
              subtotalBs: 524.0,
            },
          ],
        },
        {
          id: 'sale_punto',
          nombre: 'Barra',
          closedAt: '2026-12-20T01:00:00.000Z',
          dayKey: '2026-12-20',
          bcvRateSnapshot: 52.4,
          paymentMethod: 'punto',
          totalUsd: 5.0,
          totalBs: 262.0,
          items: [
            {
              productId: 'prod_polar',
              nombre: 'Cerveza Polar Pilsen',
              cantidad: 1,
              precioUnitarioUsd: 5.0,
              subtotalUsd: 5.0,
              subtotalBs: 262.0,
            },
          ],
        },
        {
          id: 'sale_mix',
          nombre: 'Terraza',
          closedAt: '2026-12-20T02:00:00.000Z',
          dayKey: '2026-12-20',
          bcvRateSnapshot: 50.0,
          paymentMethod: 'mixto',
          mixedDetail: {
            efectivoUsd: 4.0,
            pagoMovilBs: 300.0,
            puntoBs: 0,
          },
          totalUsd: 10.0,
          totalBs: 500.0,
          items: [
            {
              productId: 'prod_polar',
              nombre: 'Cerveza Polar Pilsen',
              cantidad: 2,
              precioUnitarioUsd: 5.0,
              subtotalUsd: 10.0,
              subtotalBs: 500.0,
            },
          ],
        },
      ],
      activeTabId: 'tab_1',
    };

    const result = validateAndMigrateState(legacyV1);
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.equal(result.migratedFromVersion, 1);
    assert.equal(result.state.schemaVersion, SCHEMA_VERSION);
    assert.equal(result.state.settings.theme, 'caribe_dark');
    assert.equal(result.state.settings.businessName, 'Tasca Caribe');
    assert.equal(result.state.settings.bcvRate, 60.0);
    assert.deepEqual(result.state.settings.defaultCashFund, { usd: 11, bs: 1100 });

    // Exactly 9 official channels, zero Zelle/Binance
    assert.equal(result.state.settings.paymentChannels.length, 9);
    for (const ch of result.state.settings.paymentChannels) {
      assert.equal(/zelle|binance/i.test(ch.label), false);
      assert.equal(/zelle|binance/i.test(ch.id), false);
    }

    // Inventory & open tabs preserved
    assert.equal(result.state.products.length, 1);
    assert.equal(result.state.products[0].stock, 42);
    assert.equal(result.state.openTabs.length, 1);
    assert.equal(result.state.openTabs[0].nombre, 'Mesa 4');
    assert.equal(result.state.activeTabId, 'tab_1');

    // Closed tab snapshots strictly immutable (NOT recalculated at current 60.0 rate)
    const [salePm, salePunto, saleMix] = result.state.closedTabs;
    assert.equal(salePm.bcvRateSnapshot, 52.4);
    assert.equal(salePm.totalUsd, 10.0);
    assert.equal(salePm.totalBs, 524.0);
    assert.equal(salePm.status, 'paid');
    assert.equal(salePm.payments[0].channelId, 'vzla_personal');
    assert.equal(salePm.items.length, 1);

    assert.equal(salePunto.payments[0].channelId, 'punto_banesco');
    assert.equal(salePunto.totalBs, 262.0);

    // Mixed v1 sale split properly across Efectivo $ and Vzla Personal
    assert.equal(saleMix.bcvRateSnapshot, 50.0);
    assert.equal(saleMix.payments.length, 2);
    assert.equal(saleMix.payments[0].channelId, 'efectivo_usd');
    assert.equal(saleMix.payments[0].amountUsd, 4.0);
    assert.equal(saleMix.payments[0].amountBs, 200.0);
    assert.equal(saleMix.payments[1].channelId, 'vzla_personal');
    assert.equal(saleMix.payments[1].amountUsd, 6.0);
    assert.equal(saleMix.payments[1].amountBs, 300.0);
  });

  it('rejects incompatible schema versions cleanly', () => {
    const res = validateAndMigrateState({ schemaVersion: 99, settings: {}, products: [] });
    assert.equal(res.ok, false);
  });
});

describe('Mixed payments between Efectivo $ (USD) and Bs channels', () => {
  const channels = createDefaultPaymentChannels();
  const efectivoUsd = channels.find((c) => c.id === 'efectivo_usd')!;
  const puntoBanesco = channels.find((c) => c.id === 'punto_banesco')!;
  const vzlaPersonal = channels.find((c) => c.id === 'vzla_personal')!;

  it('validates balanced USD + Bs mixed payments accurately', () => {
    const bcvRate = 52.4;
    const targetUsd = 15.0;
    const targetBs = 786.0;

    // Customer pays $5 in Efectivo $ (= 262.00 Bs) and 524.00 Bs in Punto BANESCO (= $10)
    const p1 = buildAllocationFromNativeAmount(efectivoUsd, 5, bcvRate);
    const p2 = buildAllocationFromNativeAmount(puntoBanesco, 524, bcvRate);

    assert.equal(p1.amountUsd, 5.0);
    assert.equal(p1.amountBs, 262.0);
    assert.equal(p2.amountUsd, 10.0);
    assert.equal(p2.amountBs, 524.0);

    const check = evaluateMixedPaymentBalance([p1, p2], targetUsd, targetBs, bcvRate);
    assert.equal(check.isBalanced, true);
    assert.equal(check.isOverpaid, false);
    assert.equal(check.remainingUsd, 0);
    assert.equal(check.remainingBs, 0);

    const normalized = normalizeBalancedAllocations([p1, p2], targetUsd, targetBs);
    assert.equal(normalized.reduce((s, a) => s + a.amountUsd, 0), 15.0);
    assert.equal(normalized.reduce((s, a) => s + a.amountBs, 0), 786.0);
  });

  it('supports up to 3 mixed channels with exact cent normalization', () => {
    assert.equal(MAX_MIXED_PAYMENT_CHANNELS, 3);
    const bcvRate = 52.4;
    const p1 = buildAllocationFromNativeAmount(efectivoUsd, 5, bcvRate);
    const p2 = buildAllocationFromNativeAmount(puntoBanesco, 262, bcvRate);
    const p3 = buildAllocationFromNativeAmount(vzlaPersonal, 262, bcvRate);
    const check = evaluateMixedPaymentBalance([p1, p2, p3], 15.0, 786.0, bcvRate);
    assert.equal(check.isBalanced, true);
    const normalized = normalizeBalancedAllocations([p1, p2, p3], 15.0, 786.0);
    assert.equal(normalized.length, 3);
    assert.equal(normalized.reduce((s, a) => s + a.amountUsd, 0), 15.0);
    assert.equal(normalized.reduce((s, a) => s + a.amountBs, 0), 786.0);
  });

  it('detects underpaid and overpaid mixed splits', () => {
    const bcvRate = 50.0;
    const under = evaluateMixedPaymentBalance(
      [
        buildAllocationFromNativeAmount(efectivoUsd, 4, bcvRate),
        buildAllocationFromNativeAmount(vzlaPersonal, 200, bcvRate),
      ],
      10.0,
      500.0,
      bcvRate,
    );
    assert.equal(under.isBalanced, false);
    assert.equal(under.isOverpaid, false);
    assert.equal(under.remainingUsd, 2.0);
    assert.equal(under.remainingBs, 100.0);

    const over = evaluateMixedPaymentBalance(
      [
        buildAllocationFromNativeAmount(efectivoUsd, 8, bcvRate),
        buildAllocationFromNativeAmount(vzlaPersonal, 200, bcvRate),
      ],
      10.0,
      500.0,
      bcvRate,
    );
    assert.equal(over.isBalanced, false);
    assert.equal(over.isOverpaid, true);
    assert.equal(over.remainingUsd, -2.0);
  });
});

describe('Closure accounting rules (Fondo Caja, Deuda, Total Ventas, Propinas)', () => {
  const sampleItems = [
    {
      productId: 'p1',
      nombre: 'Tequeños (x6)',
      cantidad: 2,
      precioUnitarioUsd: 5.0,
      subtotalUsd: 10.0,
      subtotalBs: 524.0,
    },
  ];

  it('computes Total Ventas = Total Cobrado + Deuda and strictly excludes Fondo Caja and Propinas', () => {
    const tabs: ClosedTab[] = [
      {
        id: 'sale_1',
        nombre: 'Mesa 1',
        closedAt: '2026-12-21T20:00:00.000Z',
        dayKey: '2026-12-21',
        bcvRateSnapshot: 52.4,
        status: 'paid',
        payments: [
          { channelId: 'efectivo_usd', amountUsd: 5.0, amountBs: 262.0 },
          { channelId: 'punto_banesco', amountUsd: 5.0, amountBs: 262.0 },
        ],
        tipUsd: 2.0,
        tipBs: 104.8,
        totalUsd: 10.0,
        totalBs: 524.0,
        items: sampleItems,
      },
      {
        id: 'sale_2',
        nombre: 'Barra',
        closedAt: '2026-12-21T21:00:00.000Z',
        dayKey: '2026-12-21',
        bcvRateSnapshot: 60.0,
        status: 'paid',
        payments: [{ channelId: 'bancamiga_juridico', amountUsd: 8.0, amountBs: 480.0 }],
        tipUsd: 1.5,
        tipBs: 90.0,
        totalUsd: 8.0,
        totalBs: 480.0,
        items: [
          {
            productId: 'p2',
            nombre: 'Hamburguesa',
            cantidad: 1,
            precioUnitarioUsd: 8.0,
            subtotalUsd: 8.0,
            subtotalBs: 480.0,
          },
        ],
      },
      {
        id: 'debt_1',
        nombre: 'Carlos (Fiado)',
        closedAt: '2026-12-21T21:30:00.000Z',
        dayKey: '2026-12-21',
        bcvRateSnapshot: 60.0,
        status: 'debt',
        payments: [],
        tipUsd: 0,
        tipBs: 0,
        debtNote: 'Paga mañana',
        totalUsd: 12.0,
        totalBs: 720.0,
        items: [
          {
            productId: 'p3',
            nombre: 'Mojito Clásico',
            cantidad: 2,
            precioUnitarioUsd: 6.0,
            subtotalUsd: 12.0,
            subtotalBs: 720.0,
          },
        ],
      },
    ];

    const summary = computeClosureSummary(tabs, CANONICAL_PAYMENT_CHANNELS, {
      usd: 11,
      bs: 1100,
    });

    // Fondo Caja stored independently, NOT added to totals
    assert.deepEqual(summary.cashFund, { usd: 11, bs: 1100 });

    // Channel totals
    const efUsd = summary.channelRows.find((r) => r.channelId === 'efectivo_usd')!;
    const pBanesco = summary.channelRows.find((r) => r.channelId === 'punto_banesco')!;
    const bJuridico = summary.channelRows.find((r) => r.channelId === 'bancamiga_juridico')!;
    assert.equal(efUsd.totalUsd, 5.0);
    assert.equal(efUsd.totalBs, 262.0);
    assert.equal(pBanesco.totalUsd, 5.0);
    assert.equal(pBanesco.totalBs, 262.0);
    assert.equal(bJuridico.totalUsd, 8.0);
    assert.equal(bJuridico.totalBs, 480.0);

    // Total Cobrado = 5 + 5 + 8 = $18.00 | 262 + 262 + 480 = 1004.00 Bs (NO Fondo, NO Propinas, NO Deuda)
    assert.equal(summary.totalCobrado.usd, 18.0);
    assert.equal(summary.totalCobrado.bs, 1004.0);
    assert.equal(summary.totalCobrado.count, 2);

    // Deuda = $12.00 | 720.00 Bs
    assert.equal(summary.deuda.usd, 12.0);
    assert.equal(summary.deuda.bs, 720.0);
    assert.equal(summary.deuda.count, 1);

    // Total Ventas = Total Cobrado + Deuda = $30.00 | 1724.00 Bs (NO Fondo, NO Propinas)
    assert.equal(summary.totalVentas.usd, 30.0);
    assert.equal(summary.totalVentas.bs, 1724.0);

    // Propinas strictly separate: $3.50 | 194.80 Bs
    assert.equal(summary.propinas.usd, 3.5);
    assert.equal(summary.propinas.bs, 194.8);
    assert.equal(summary.propinas.count, 2);

    // Changing Fondo Caja does not alter Total Cobrado or Total Ventas
    const differentFund = computeClosureSummary(tabs, CANONICAL_PAYMENT_CHANNELS, {
      usd: 100,
      bs: 9500,
    });
    assert.equal(differentFund.totalCobrado.usd, summary.totalCobrado.usd);
    assert.equal(differentFund.totalVentas.usd, summary.totalVentas.usd);
    assert.equal(differentFund.totalVentas.bs, summary.totalVentas.bs);
  });

  it('moves settled debt from Deuda into Total Cobrado keeping Total Ventas invariant', () => {
    const debtTab: ClosedTab = {
      id: 'debt_99',
      nombre: 'Mesa VIP',
      closedAt: '2026-12-21T20:00:00.000Z',
      dayKey: '2026-12-21',
      bcvRateSnapshot: 55.0,
      status: 'debt',
      payments: [],
      tipUsd: 0,
      tipBs: 0,
      totalUsd: 20.0,
      totalBs: 1100.0,
      items: sampleItems,
    };

    const before = computeClosureSummary([debtTab], CANONICAL_PAYMENT_CHANNELS, {
      usd: 11,
      bs: 1100,
    });
    assert.equal(before.totalCobrado.usd, 0);
    assert.equal(before.deuda.usd, 20.0);
    assert.equal(before.totalVentas.usd, 20.0);

    // Settle debt with mixed payment ($10 Efectivo $ + 550 Bs Vzla Jurídico) + $3 tip
    const settledTab: ClosedTab = {
      ...debtTab,
      status: 'paid',
      payments: [
        { channelId: 'efectivo_usd', amountUsd: 10.0, amountBs: 550.0 },
        { channelId: 'vzla_juridico', amountUsd: 10.0, amountBs: 550.0 },
      ],
      tipUsd: 3.0,
      tipBs: 165.0,
      settledAt: '2026-12-21T22:00:00.000Z',
    };

    const after = computeClosureSummary([settledTab], CANONICAL_PAYMENT_CHANNELS, {
      usd: 11,
      bs: 1100,
    });
    assert.equal(after.deuda.usd, 0);
    assert.equal(after.deuda.bs, 0);
    assert.equal(after.totalCobrado.usd, 20.0);
    assert.equal(after.totalCobrado.bs, 1100.0);
    assert.equal(after.totalVentas.usd, before.totalVentas.usd);
    assert.equal(after.totalVentas.bs, before.totalVentas.bs);
    assert.equal(after.propinas.usd, 3.0);
    assert.equal(after.propinas.bs, 165.0);
  });

  it('generates clean plain-text WhatsApp closure summary with Fondo Caja, active channels, Deuda, Total Ventas, and Propinas', () => {
    const customChannels = createDefaultPaymentChannels().map((c) =>
      c.id === 'punto_banesco' ? { ...c, label: 'POS Banesco Barra' } : c,
    );

    const tabs: ClosedTab[] = [
      {
        id: 'sale_wa',
        nombre: 'Mesa 2',
        closedAt: '2026-12-21T22:00:00.000Z',
        dayKey: '2026-12-21',
        bcvRateSnapshot: 52.4,
        status: 'paid',
        payments: [{ channelId: 'punto_banesco', amountUsd: 10.0, amountBs: 524.0 }],
        tipUsd: 1.0,
        tipBs: 52.4,
        totalUsd: 10.0,
        totalBs: 524.0,
        items: sampleItems,
      },
      {
        id: 'debt_wa',
        nombre: 'Luis',
        closedAt: '2026-12-21T22:15:00.000Z',
        dayKey: '2026-12-21',
        bcvRateSnapshot: 52.4,
        status: 'debt',
        payments: [],
        tipUsd: 0,
        tipBs: 0,
        totalUsd: 5.0,
        totalBs: 262.0,
        items: sampleItems,
      },
    ];

    const summary = computeClosureSummary(tabs, customChannels, { usd: 11, bs: 1100 });
    const text = formatWhatsAppClosureText({
      businessName: 'Bar Caribe 1978',
      periodLabel: 'Hoy (21 dic)',
      currentBcvRate: 52.4,
      summary,
    });

    assert.match(text, /\*CIERRE DE CAJA — Bar Caribe 1978\*/);
    assert.match(text, /\*Fondo Caja:\* \$11\.00 \/ 1,100\.00 Bs/);
    assert.match(text, /POS Banesco Barra: \$10\.00 \| 524\.00 Bs/);
    assert.doesNotMatch(text, /Efectivo Bs/); // Zero-movement channels omitted for concise WhatsApp text
    assert.doesNotMatch(text, /Zelle|Binance/i);
    assert.match(text, /\*Total Cobrado:\* \$10\.00 \| 524\.00 Bs/);
    assert.match(text, /\*Deuda:\* \$5\.00 \| 262\.00 Bs \(1\)/);
    assert.match(text, /- Luis: \$5\.00 \(262\.00 Bs\)/);
    assert.match(text, /\*Total Ventas:\* \$15\.00 \| 786\.00 Bs/);
    assert.match(text, /\*Propinas \(aparte\):\* \$1\.00 \| 52\.40 Bs/);
  });
});

describe('Night-shift business day cutoff (getBusinessDayKey)', () => {
  it('keeps Friday night and Saturday early-morning sales in the same Friday shift with 6 AM cutoff', () => {
    const fridayNight = new Date(2026, 11, 25, 23, 30, 0); // Fri Dec 25, 11:30 PM
    const saturdayEarly = new Date(2026, 11, 26, 2, 45, 0); // Sat Dec 26, 2:45 AM
    const saturdayBeforeCutoff = new Date(2026, 11, 26, 5, 59, 0); // Sat Dec 26, 5:59 AM
    const saturdayAfterCutoff = new Date(2026, 11, 26, 6, 0, 0); // Sat Dec 26, 6:00 AM

    assert.equal(getBusinessDayKey(fridayNight, 6), '2026-12-25');
    assert.equal(getBusinessDayKey(saturdayEarly, 6), '2026-12-25');
    assert.equal(getBusinessDayKey(saturdayBeforeCutoff, 6), '2026-12-25');
    assert.equal(getBusinessDayKey(saturdayAfterCutoff, 6), '2026-12-26');
    assert.equal(getPreviousDayKey('2026-12-26'), '2026-12-25');
  });

  it('splits at midnight when cutoffHour is 0', () => {
    const fridayLate = new Date(2026, 11, 25, 23, 59, 0);
    const saturdayMidnight = new Date(2026, 11, 26, 0, 5, 0);

    assert.equal(getBusinessDayKey(fridayLate, 0), '2026-12-25');
    assert.equal(getBusinessDayKey(saturdayMidnight, 0), '2026-12-26');
  });
});

describe('Cash change helper (computeCashChange) and WhatsApp tab receipt', () => {
  it('computes dual-currency change for Efectivo $ and Efectivo Bs accurately', () => {
    const usdChange = computeCashChange({
      receivedAmount: 20,
      currency: 'USD',
      totalUsd: 6.5,
      totalBs: 340.6,
      bcvRate: 52.4,
    });
    assert.equal(usdChange.isEnough, true);
    assert.equal(usdChange.changeUsd, 13.5);
    assert.equal(usdChange.changeBs, 707.4);

    const bsChange = computeCashChange({
      receivedAmount: 500,
      currency: 'BS',
      totalUsd: 6.5,
      totalBs: 340.6,
      bcvRate: 52.4,
    });
    assert.equal(bsChange.isEnough, true);
    assert.equal(bsChange.changeBs, 159.4);
    assert.equal(bsChange.changeUsd, 3.04);

    const short = computeCashChange({
      receivedAmount: 5,
      currency: 'USD',
      totalUsd: 6.5,
      totalBs: 340.6,
      bcvRate: 52.4,
    });
    assert.equal(short.isEnough, false);
    assert.equal(short.changeUsd, -1.5);
  });

  it('formats plain-text customer tab and debt receipts for WhatsApp', () => {
    const text = formatWhatsAppTabText({
      businessName: 'Comanda Local',
      tabName: 'Mesa 2',
      items: [
        { nombre: 'Cerveza Polar Pilsen', cantidad: 4, subtotalUsd: 6.0 },
        { nombre: 'Tequeños (x6)', cantidad: 1, subtotalUsd: 5.0 },
      ],
      totalUsd: 11.0,
      totalBs: 576.4,
      bcvRate: 52.4,
      isDebt: true,
      debtNote: 'Paga el viernes',
    });

    assert.match(text, /\*Comanda Local — Cuenta pendiente\*/);
    assert.match(text, /\*Mesa 2\* \(Paga el viernes\)/);
    assert.match(text, /4× Cerveza Polar Pilsen: \$6\.00/);
    assert.match(text, /\*Total:\* \$11\.00 \| 576\.40 Bs/);
    assert.match(text, /Tasa BCV: Bs 52\.40/);
  });
});

describe('updateClosedTabPayments', () => {
  it('moves $24.00 (22,763.04 Bs at BCV 948.46) from vzla_personal to vzla_juridico without mutating snapshots', () => {
    const baseTab: ClosedTab = {
      id: 'tab_familia',
      nombre: 'Familia',
      kind: 'mesa',
      serviceType: 'local',
      closedAt: '2026-12-23T02:08:00.000Z',
      dayKey: '2026-12-22',
      bcvRateSnapshot: 948.46,
      status: 'paid',
      payments: [
        {
          channelId: 'vzla_personal',
          amountUsd: 24.0,
          amountBs: 22763.04,
          labelSnapshot: 'Vzla Personal',
          receiptId: 'rcpt_123',
        },
      ],
      tipUsd: 0,
      tipBs: 0,
      totalUsd: 24.0,
      totalBs: 22763.04,
      items: [
        {
          productId: 'p_teq',
          nombre: 'Tequeños (x6)',
          cantidad: 1,
          precioUnitarioUsd: 6.0,
          subtotalUsd: 6.0,
          subtotalBs: 5690.76,
        },
        {
          productId: 'p_mojito',
          nombre: 'Mojito 2X6',
          cantidad: 3,
          precioUnitarioUsd: 6.0,
          subtotalUsd: 18.0,
          subtotalBs: 17072.28,
        },
      ],
    };

    const updated = updateClosedTabPayments(baseTab, [
      {
        channelId: 'vzla_juridico',
        amountUsd: 24.0,
        amountBs: 22763.04,
        labelSnapshot: 'Vzla Jurídico',
        receiptId: 'rcpt_123',
      },
    ]);

    assert.equal(updated.id, baseTab.id);
    assert.equal(updated.closedAt, baseTab.closedAt);
    assert.equal(updated.dayKey, baseTab.dayKey);
    assert.equal(updated.bcvRateSnapshot, baseTab.bcvRateSnapshot);
    assert.deepEqual(updated.items, baseTab.items);
    assert.equal(updated.totalUsd, 24.0);
    assert.equal(updated.totalBs, 22763.04);
    assert.equal(updated.payments[0].receiptId, 'rcpt_123');
    assert.equal(updated.payments[0].channelId, 'vzla_juridico');
    assert.equal(updated.payments[0].labelSnapshot, 'Vzla Jurídico');

    const summary = computeClosureSummary([updated], createDefaultPaymentChannels(), {
      usd: 11,
      bs: 1100,
    });
    const vzlaPersonal = summary.channelRows.find((r) => r.channelId === 'vzla_personal');
    const vzlaJuridico = summary.channelRows.find((r) => r.channelId === 'vzla_juridico');
    assert.equal(vzlaPersonal?.totalUsd, 0);
    assert.equal(vzlaPersonal?.totalBs, 0);
    assert.equal(vzlaJuridico?.totalUsd, 24.0);
    assert.equal(vzlaJuridico?.totalBs, 22763.04);
    assert.equal(summary.totalCobrado.usd, 24.0);
    assert.equal(summary.totalVentas.usd, 24.0);
  });

  it('syncs tipChannelId when single payment channel changes and matched prior tipChannelId, and respects explicit tipOverride', () => {
    const withTip: ClosedTab = {
      id: 'tab_tip',
      nombre: 'Mesa 4',
      closedAt: '2026-12-23T02:10:00.000Z',
      dayKey: '2026-12-22',
      bcvRateSnapshot: 948.46,
      status: 'paid',
      payments: [
        {
          channelId: 'vzla_personal',
          amountUsd: 10.0,
          amountBs: 9484.6,
          labelSnapshot: 'Vzla Personal',
        },
      ],
      tipUsd: 2.0,
      tipBs: 1896.92,
      tipChannelId: 'vzla_personal',
      totalUsd: 10.0,
      totalBs: 9484.6,
      items: [],
    };

    const synced = updateClosedTabPayments(withTip, [
      {
        channelId: 'vzla_juridico',
        amountUsd: 10.0,
        amountBs: 9484.6,
        labelSnapshot: 'Vzla Jurídico',
      },
    ]);
    assert.equal(synced.tipUsd, 2.0);
    assert.equal(synced.tipBs, 1896.92);
    assert.equal(synced.tipChannelId, 'vzla_juridico');

    const overridden = updateClosedTabPayments(
      withTip,
      [
        {
          channelId: 'vzla_juridico',
          amountUsd: 10.0,
          amountBs: 9484.6,
          labelSnapshot: 'Vzla Jurídico',
        },
      ],
      { tipUsd: 0, tipBs: 0, tipChannelId: 'efectivo_usd' },
    );
    assert.equal(overridden.tipUsd, 0);
    assert.equal(overridden.tipBs, 0);
    assert.equal(overridden.tipChannelId, undefined);
  });
});

describe('validateAndMigrateState preserves v3 Cocina & modifier metadata', () => {
  it('keeps station, available, removableIngredients, extras, mixerChoices, prepStatus, and serviceType', () => {
    const rawState = {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: '2026-12-23T12:00:00.000Z',
      settings: {
        bcvRate: 52.4,
        bcvUpdatedAt: '2026-12-23T12:00:00.000Z',
        businessName: 'Comanda Local',
        theme: 'caribe_dark',
        paymentChannels: createDefaultPaymentChannels(),
        defaultCashFund: { usd: 11, bs: 1100 },
        shiftCutoffHour: 6,
      },
      products: [
        {
          id: 'p_burger',
          nombre: 'Hamburguesa Premium',
          categoria: 'Hamburguesas',
          precioUsd: 9.5,
          stock: 10,
          stockMinimo: 2,
          usageCount: 3,
          available: false,
          station: 'cocina',
          removableIngredients: ['cebolla', 'tomate'],
          extras: [{ id: 'ex_bacon', label: 'Tocineta', priceUsd: 2 }],
        },
        {
          id: 'p_ron',
          nombre: 'Servicio Ron Gran Reserva',
          categoria: 'Servicios',
          precioUsd: 28,
          stock: 4,
          stockMinimo: 1,
          usageCount: 1,
          station: 'barra',
          isService: true,
          mixerChoices: [
            {
              id: 'mix_coca',
              label: 'Coca-Cola 1L',
              deductions: [{ productId: 'p_coca_1l', qty: 1 }],
            },
          ],
        },
      ],
      openTabs: [
        {
          id: 'tab_1',
          nombre: 'Mesa 1',
          serviceType: 'delivery',
          deliveryFeeUsd: 2,
          createdAt: '2026-12-23T12:00:00.000Z',
          updatedAt: '2026-12-23T12:00:00.000Z',
          items: [
            {
              lineId: 'line_1',
              productId: 'p_burger',
              nombre: 'Hamburguesa Premium',
              precioUsd: 11.5,
              cantidad: 1,
              removed: ['cebolla'],
              extras: [{ id: 'ex_bacon', label: 'Tocineta', priceUsd: 2 }],
              note: 'Sin salsas',
              station: 'cocina',
              prepStatus: 'preparing',
              orderedAt: '2026-12-23T12:01:00.000Z',
            },
          ],
        },
      ],
      closedTabs: [],
      cashFundsByDay: {},
      activeTabId: 'tab_1',
    };

    const res = validateAndMigrateState(rawState);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    const burger = res.state.products.find((p) => p.id === 'p_burger');
    assert.equal(burger?.station, 'cocina');
    assert.equal(burger?.available, false);
    assert.deepEqual(burger?.removableIngredients, ['cebolla', 'tomate']);
    assert.deepEqual(burger?.extras, [{ id: 'ex_bacon', label: 'Tocineta', priceUsd: 2 }]);

    const ron = res.state.products.find((p) => p.id === 'p_ron');
    assert.equal(ron?.isService, true);
    assert.equal(ron?.mixerChoices?.[0]?.label, 'Coca-Cola 1L');

    const tab = res.state.openTabs[0];
    assert.equal(tab.serviceType, 'delivery');
    assert.equal(tab.deliveryFeeUsd, 2);
    assert.equal(tab.items[0].station, 'cocina');
    assert.equal(tab.items[0].prepStatus, 'preparing');
    assert.deepEqual(tab.items[0].removed, ['cebolla']);
    assert.equal(tab.items[0].note, 'Sin salsas');
  });
});

describe('extractJuridicoPayments', () => {
  it('extracts vzla_juridico and bancamiga_juridico entries including mixed payments, excluding debts and personal channels', () => {
    const tabs: ClosedTab[] = [
      {
        id: 'sale_1',
        nombre: 'Mesa 1',
        closedAt: '2026-12-23T20:00:00.000Z',
        dayKey: '2026-12-23',
        bcvRateSnapshot: 948.46,
        status: 'paid',
        payments: [
          {
            channelId: 'vzla_personal',
            amountUsd: 10,
            amountBs: 9484.6,
          },
        ],
        tipUsd: 0,
        tipBs: 0,
        totalUsd: 10,
        totalBs: 9484.6,
        items: [],
      },
      {
        id: 'sale_2',
        nombre: 'Familia',
        closedAt: '2026-12-23T20:10:00.000Z',
        dayKey: '2026-12-23',
        bcvRateSnapshot: 948.46,
        status: 'paid',
        payments: [
          {
            channelId: 'vzla_juridico',
            amountUsd: 24,
            amountBs: 22763.04,
            reference: '123456',
            receiptId: 'rcpt_abc',
          },
        ],
        tipUsd: 0,
        tipBs: 0,
        totalUsd: 24,
        totalBs: 22763.04,
        items: [],
      },
      {
        id: 'det_3',
        nombre: 'Detallado · Barra',
        kind: 'detallado',
        closedAt: '2026-12-23T20:30:00.000Z',
        dayKey: '2026-12-23',
        bcvRateSnapshot: 948.46,
        status: 'paid',
        payments: [
          {
            channelId: 'efectivo_usd',
            amountUsd: 5,
            amountBs: 4742.3,
          },
          {
            channelId: 'bancamiga_juridico',
            amountUsd: 15,
            amountBs: 14226.9,
            reference: '998877',
          },
        ],
        tipUsd: 0,
        tipBs: 0,
        totalUsd: 20,
        totalBs: 18969.2,
        items: [],
      },
      {
        id: 'debt_4',
        nombre: 'Mesa 4',
        closedAt: '2026-12-23T20:40:00.000Z',
        dayKey: '2026-12-23',
        bcvRateSnapshot: 948.46,
        status: 'debt',
        payments: [],
        tipUsd: 0,
        tipBs: 0,
        totalUsd: 12,
        totalBs: 11381.52,
        items: [],
      },
    ];

    const entries = extractJuridicoPayments(tabs, CANONICAL_PAYMENT_CHANNELS);
    assert.equal(entries.length, 2);

    // Newest first
    assert.equal(entries[0].checkId, 'det_3__1');
    assert.equal(entries[0].channelId, 'bancamiga_juridico');
    assert.equal(entries[0].isMixed, true);
    assert.equal(entries[0].kind, 'detallado');
    assert.equal(entries[0].amountUsd, 15);
    assert.equal(entries[0].amountBs, 14226.9);
    assert.equal(entries[0].reference, '998877');

    assert.equal(entries[1].checkId, 'sale_2__0');
    assert.equal(entries[1].channelId, 'vzla_juridico');
    assert.equal(entries[1].isMixed, false);
    assert.equal(entries[1].amountUsd, 24);
    assert.equal(entries[1].amountBs, 22763.04);
    assert.equal(entries[1].receiptId, 'rcpt_abc');
  });

  it('excludes voided internal/courtesy tabs (kind: interno) from closure totals and cash fund', () => {
    const tabs: ClosedTab[] = [
      {
        id: 'int_1',
        nombre: 'Consumo Jefe',
        kind: 'interno',
        closedAt: '2026-12-30T20:00:00.000Z',
        dayKey: '2026-12-30',
        bcvRateSnapshot: 950,
        status: 'voided',
        payments: [],
        tipUsd: 0,
        tipBs: 0,
        voidReason: 'Consumo interno · Jefe',
        voidNote: 'Amigo del jefe',
        voidedAt: '2026-12-30T20:00:00.000Z',
        voidedByUid: 'u_caja',
        voidedByName: 'Caja',
        totalUsd: 18,
        totalBs: 17100,
        items: [],
      },
    ];
    const summary = computeClosureSummary(
      tabs,
      CANONICAL_PAYMENT_CHANNELS,
      { usd: 11, bs: 1100 },
    );
    assert.equal(summary.totalCobrado.usd, 0);
    assert.equal(summary.totalCobrado.bs, 0);
    assert.equal(summary.deuda.usd, 0);
    assert.equal(summary.totalVentas.usd, 0);
    assert.equal(summary.propinas.usd, 0);
    assert.equal(summary.cashFund.usd, 11);
    assert.equal(summary.cashFund.bs, 1100);
  });
});




