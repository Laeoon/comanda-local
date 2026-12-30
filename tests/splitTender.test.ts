import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAllocationFromNativeAmount,
  computeClosureSummary,
  evaluateSplitTenderBalance,
  extractJuridicoPayments,
  finalizeSplitTenderAllocations,
} from '../src/data/accounting.ts';
import type { ClosedTab } from '../src/types.ts';
import { createDefaultPaymentChannels } from '../src/types.ts';

describe('Split Tender / Multi-Tender Bimoneda ("Mitimiti")', () => {
  const channels = createDefaultPaymentChannels();
  const byId = (id: string) => {
    const ch = channels.find((c) => c.id === id);
    if (!ch) throw new Error(`Missing channel ${id}`);
    return ch;
  };

  const efectivoUsd = byId('efectivo_usd');
  const efectivoBs = byId('efectivo_bs');
  const puntoBanesco = byId('punto_banesco');
  const vzlaPersonal = byId('vzla_personal');
  const vzlaJuridico = byId('vzla_juridico');
  const banescoPersonal = byId('banesco_personal');

  it('supports repeating the exact same channel (30,000 Bs + 5,000 Bs on Punto BANESCO) and sums accurately in Caja', () => {
    const bcvRate = 500;
    const totalUsd = 70.0;
    const totalBs = 35000.0;

    const p1 = buildAllocationFromNativeAmount(puntoBanesco, 30000, bcvRate);
    const p2 = buildAllocationFromNativeAmount(puntoBanesco, 5000, bcvRate);

    const balance = evaluateSplitTenderBalance([p1, p2], totalUsd, totalBs, bcvRate);
    assert.equal(balance.canConfirm, true);
    assert.equal(balance.isBalanced, true);
    assert.equal(balance.hasChangeDue, false);
    assert.equal(balance.distinctChannelCount, 1);

    const finalized = finalizeSplitTenderAllocations(
      [{ allocation: p1 }, { allocation: p2 }],
      totalUsd,
      totalBs,
      bcvRate,
    );
    assert.equal(finalized.wasConsolidated, false);
    assert.equal(finalized.payments.length, 2);
    assert.equal(finalized.payments[0].channelId, 'punto_banesco');
    assert.equal(finalized.payments[0].amountBs, 30000);
    assert.equal(finalized.payments[1].channelId, 'punto_banesco');
    assert.equal(finalized.payments[1].amountBs, 5000);

    // Closure summary sums both into Punto BANESCO and counts 1 ticket
    const tab: ClosedTab = {
      id: 'tab_miti_1',
      nombre: 'Mesa 5',
      closedAt: '2026-12-29T21:00:00.000Z',
      dayKey: '2026-12-29',
      bcvRateSnapshot: bcvRate,
      status: 'paid',
      payments: finalized.payments,
      tipUsd: 0,
      tipBs: 0,
      totalUsd,
      totalBs,
      items: [],
    };
    const summary = computeClosureSummary([tab], channels);
    const puntoRow = summary.channelRows.find((r) => r.channelId === 'punto_banesco')!;
    assert.equal(puntoRow.totalUsd, 70);
    assert.equal(puntoRow.totalBs, 35000);
    assert.equal(puntoRow.count, 1);
    assert.equal(summary.totalCobrado.usd, 70);
    assert.equal(summary.totalCobrado.bs, 35000);
  });

  it('mixes Efectivo $ + Punto Bs and calculates cash change due without inflating net Caja revenue', () => {
    const bcvRate = 50;
    const totalUsd = 10.0;
    const totalBs = 500.0;

    // Person A pays 200 Bs ($4) on Punto, Person B hands a $10 bill (500 Bs) -> $4 / 200 Bs change due!
    const p1 = buildAllocationFromNativeAmount(puntoBanesco, 200, bcvRate);
    const p2 = buildAllocationFromNativeAmount(efectivoUsd, 10, bcvRate);

    const balance = evaluateSplitTenderBalance([p1, p2], totalUsd, totalBs, bcvRate);
    assert.equal(balance.canConfirm, true);
    assert.equal(balance.hasChangeDue, true);
    assert.equal(balance.isInvalidOverpay, false);
    assert.equal(balance.changeDueUsd, 4.0);
    assert.equal(balance.changeDueBs, 200.0);

    const finalized = finalizeSplitTenderAllocations(
      [{ allocation: p1 }, { allocation: p2 }],
      totalUsd,
      totalBs,
      bcvRate,
    );
    assert.equal(finalized.changeDueUsd, 4.0);
    assert.equal(finalized.changeDueBs, 200.0);
    assert.equal(finalized.payments.length, 2);

    // Net recorded in Caja must equal exact $10 / 500 Bs ($4 Punto + $6 Efectivo $)
    assert.equal(finalized.payments[0].channelId, 'punto_banesco');
    assert.equal(finalized.payments[0].amountUsd, 4.0);
    assert.equal(finalized.payments[0].amountBs, 200.0);
    assert.equal(finalized.payments[1].channelId, 'efectivo_usd');
    assert.equal(finalized.payments[1].amountUsd, 6.0);
    assert.equal(finalized.payments[1].amountBs, 300.0);
  });

  it('rejects overpayment when digital channels alone exceed the bill even if cash is also present', () => {
    const bcvRate = 50;
    const totalUsd = 10.0;
    const totalBs = 500.0;

    // 600 Bs ($12) on Punto alone already exceeds $10!
    const p1 = buildAllocationFromNativeAmount(puntoBanesco, 600, bcvRate);
    const p2 = buildAllocationFromNativeAmount(efectivoUsd, 5, bcvRate);

    const balance = evaluateSplitTenderBalance([p1, p2], totalUsd, totalBs, bcvRate);
    assert.equal(balance.canConfirm, false);
    assert.equal(balance.hasChangeDue, false);
    assert.equal(balance.isInvalidOverpay, true);
  });

  it('preserves separate Pago Móvil references and capture allocationIndex for 2 payments on the same bank', () => {
    const bcvRate = 60;
    const totalUsd = 20.0;
    const totalBs = 1200.0;

    const p1 = {
      ...buildAllocationFromNativeAmount(vzlaJuridico, 700, bcvRate),
      reference: '112233',
    };
    const p2 = {
      ...buildAllocationFromNativeAmount(vzlaJuridico, 500, bcvRate),
      reference: '445566',
    };

    const finalized = finalizeSplitTenderAllocations(
      [
        { allocation: p1, captureDataUrl: 'data:image/jpeg;base64,AAA' },
        { allocation: p2, captureDataUrl: 'data:image/jpeg;base64,BBB' },
      ],
      totalUsd,
      totalBs,
      bcvRate,
    );

    assert.equal(finalized.payments.length, 2);
    assert.equal(finalized.payments[0].reference, '112233');
    assert.equal(finalized.payments[1].reference, '445566');
    assert.equal(finalized.receiptUploads.length, 2);
    assert.equal(finalized.receiptUploads[0].allocationIndex, 0);
    assert.equal(finalized.receiptUploads[0].dataUrl, 'data:image/jpeg;base64,AAA');
    assert.equal(finalized.receiptUploads[1].allocationIndex, 1);
    assert.equal(finalized.receiptUploads[1].dataUrl, 'data:image/jpeg;base64,BBB');

    // Also confirm extractJuridicoPayments produces two distinct checkIds
    const tab: ClosedTab = {
      id: 'tab_jur_2',
      nombre: 'Mesa 9',
      closedAt: '2026-12-29T22:00:00.000Z',
      dayKey: '2026-12-29',
      bcvRateSnapshot: bcvRate,
      status: 'paid',
      payments: finalized.payments,
      tipUsd: 0,
      tipBs: 0,
      totalUsd,
      totalBs,
      items: [],
    };
    const jurEntries = extractJuridicoPayments([tab], channels);
    assert.equal(jurEntries.length, 2);
    assert.equal(jurEntries[0].checkId, 'tab_jur_2__0');
    assert.equal(jurEntries[1].checkId, 'tab_jur_2__1');
  });

  it('consolidates >3 tender lines down to <=3 when using <=3 distinct channels and merges references safely', () => {
    const bcvRate = 50;
    const totalUsd = 20.0;
    const totalBs = 1000.0;

    // 4 tenders across only 2 distinct channels (3 Vzla Personal + 1 Efectivo Bs)
    const lines = [
      {
        allocation: { ...buildAllocationFromNativeAmount(vzlaPersonal, 300, bcvRate), reference: '1001' },
        captureDataUrl: 'data:image/jpeg;base64,CAP1',
      },
      {
        allocation: { ...buildAllocationFromNativeAmount(vzlaPersonal, 200, bcvRate), reference: '2002' },
      },
      {
        allocation: { ...buildAllocationFromNativeAmount(vzlaPersonal, 250, bcvRate), reference: '3003' },
      },
      {
        allocation: buildAllocationFromNativeAmount(efectivoBs, 250, bcvRate),
      },
    ];

    const balance = evaluateSplitTenderBalance(
      lines.map((l) => l.allocation),
      totalUsd,
      totalBs,
      bcvRate,
    );
    assert.equal(balance.canConfirm, true);
    assert.equal(balance.needsConsolidation, true);
    assert.equal(balance.distinctChannelCount, 2);

    const finalized = finalizeSplitTenderAllocations(lines, totalUsd, totalBs, bcvRate);
    assert.equal(finalized.wasConsolidated, true);
    assert.equal(finalized.payments.length, 2);
    assert.equal(finalized.payments[0].channelId, 'vzla_personal');
    assert.equal(finalized.payments[0].amountBs, 750);
    assert.equal(finalized.payments[0].amountUsd, 15);
    assert.equal(finalized.payments[0].reference, '1001 / 2002 / 3003');
    assert.equal(finalized.payments[1].channelId, 'efectivo_bs');
    assert.equal(finalized.payments[1].amountBs, 250);
    assert.equal(finalized.payments[1].amountUsd, 5);
    assert.equal(finalized.receiptUploads.length, 1);
    assert.equal(finalized.receiptUploads[0].allocationIndex, 0);
  });

  it('blocks confirmation when more than 3 distinct payment channels are used', () => {
    const bcvRate = 50;
    const totalUsd = 20.0;
    const totalBs = 1000.0;

    const allocs = [
      buildAllocationFromNativeAmount(efectivoUsd, 5, bcvRate),
      buildAllocationFromNativeAmount(puntoBanesco, 250, bcvRate),
      buildAllocationFromNativeAmount(vzlaPersonal, 250, bcvRate),
      buildAllocationFromNativeAmount(banescoPersonal, 250, bcvRate),
    ];

    const balance = evaluateSplitTenderBalance(allocs, totalUsd, totalBs, bcvRate);
    assert.equal(balance.distinctChannelCount, 4);
    assert.equal(balance.exceedsChannelLimit, true);
    assert.equal(balance.canConfirm, false);
  });

  it('handles $0 accounts cleanly without requiring payment lines', () => {
    const balance = evaluateSplitTenderBalance([], 0, 0, 50);
    assert.equal(balance.canConfirm, true);
    const finalized = finalizeSplitTenderAllocations([], 0, 0, 50);
    assert.deepEqual(finalized.payments, []);
    assert.deepEqual(finalized.receiptUploads, []);
  });
});
