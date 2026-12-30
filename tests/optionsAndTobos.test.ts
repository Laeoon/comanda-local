import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeItemsStockDeltas } from '../src/data/inventory.ts';
import {
  applyToboDeliveryRound,
  computeOptionPriceDeltaUsd,
  formatSelectedOptionsSummary,
  getDefaultOptionGroupsForProductId,
  isOptionChoiceAvailable,
  isOptionGroupSatisfied,
  TOBO_12_BEER_IDS,
  TOBO_14_VERDE_BEER_IDS,
} from '../src/data/options.ts';
import type { Product, StockItem, TabItem } from '../src/types.ts';

const NOW = '2026-12-30T16:00:00.000Z';

describe('DIY option groups (Hamburguesas & Tequeños mixtos)', () => {
  it('validates burger and mixed tequeño option counts and formats kitchen summaries', () => {
    const dobleGroups = getDefaultOptionGroupsForProductId('prod_burger_doble_play');
    assert.ok(dobleGroups && dobleGroups.length === 2);
    assert.equal(dobleGroups[1].requiredCount, 2);
    assert.equal(isOptionGroupSatisfied(dobleGroups[1], { prot_carne: 1 }), false);
    assert.equal(
      isOptionGroupSatisfied(dobleGroups[1], { prot_carne: 1, prot_pollo_frito: 1 }),
      true,
    );

    const teqGroups = getDefaultOptionGroupsForProductId('prod_tequenos');
    assert.ok(teqGroups && teqGroups.length === 1);
    assert.equal(teqGroups[0].requiredCount, 6);
    assert.equal(isOptionGroupSatisfied(teqGroups[0], { teq_queso: 3, teq_chistorra: 2 }), false);
    assert.equal(
      isOptionGroupSatisfied(teqGroups[0], {
        teq_queso: 3,
        teq_chistorra: 2,
        teq_tocineta: 1,
      }),
      true,
    );

    const summary = formatSelectedOptionsSummary([
      { groupId: 'grp_pan', groupLabel: 'Pan', choiceId: 'pan_brioche', label: 'Brioche', qty: 1 },
      {
        groupId: 'grp_proteinas_2',
        groupLabel: 'Proteínas (2)',
        choiceId: 'prot_carne',
        label: 'Carne',
        qty: 1,
      },
      {
        groupId: 'grp_proteinas_2',
        groupLabel: 'Proteínas (2)',
        choiceId: 'prot_pollo_frito',
        label: 'Pollo frito',
        qty: 1,
      },
    ]);
    assert.equal(summary, 'Brioche · 1 Carne, 1 Pollo frito');
  });

  it('disables choices linked to OFF toggle stock items and deducts counted option stock', () => {
    const stockItems: StockItem[] = [
      {
        id: 'stk_batata',
        area: 'cocina',
        nombre: 'Pan de Batata',
        unidad: 'uds',
        stock: 0,
        stockMinimo: 2,
        available: false,
        trackingMode: 'toggle',
        updatedAt: NOW,
      },
      {
        id: 'stk_carne',
        area: 'cocina',
        nombre: 'Carne 150g',
        unidad: 'porciones',
        stock: 20,
        stockMinimo: 4,
        available: true,
        trackingMode: 'counted',
        updatedAt: NOW,
      },
    ];
    const products: Product[] = [];

    assert.equal(
      isOptionChoiceAvailable({ id: 'pan_batata', label: 'Batata', stockId: 'stk_batata' }, products, stockItems),
      false,
    );
    assert.equal(
      isOptionChoiceAvailable({ id: 'prot_carne', label: 'Carne', stockId: 'stk_carne' }, products, stockItems),
      true,
    );

    const item: TabItem = {
      lineId: 'l1',
      productId: 'prod_burger_doble_play',
      nombre: 'Hamburguesa Doble Play',
      precioUsd: 10,
      cantidad: 2,
      selectedOptions: [
        {
          groupId: 'grp_prot',
          groupLabel: 'Proteínas (2)',
          choiceId: 'prot_carne',
          label: 'Carne',
          qty: 2,
          stockId: 'stk_carne',
          qtyPerUnit: 1,
          priceDeltaUsd: 0.5,
        },
      ],
    };

    assert.equal(computeOptionPriceDeltaUsd(item.selectedOptions), 1);
    const deltas = computeItemsStockDeltas([item], stockItems);
    assert.equal(deltas.stockItemDeltas.get('stk_carne'), 4);
  });
});

describe('Mixed Tobos by rounds ($12 vs $14 Solera Verde)', () => {
  it('enforces beer isolation, tracks delivered rounds, and skips product-level stock deduction', () => {
    const blocked = applyToboDeliveryRound({
      currentDelivered: 0,
      totalUnits: 10,
      allowedBeerIds: TOBO_12_BEER_IDS,
      beers: [{ productId: 'prod_solera_verde', label: 'Solera Verde', qty: 2 }],
      byName: 'Barra',
      atIso: NOW,
    });
    assert.equal(blocked.ok, false);

    const r1 = applyToboDeliveryRound({
      currentDelivered: 0,
      totalUnits: 10,
      allowedBeerIds: TOBO_12_BEER_IDS,
      beers: [
        { productId: 'prod_polar_light', label: 'Polar Light', qty: 2 },
        { productId: 'prod_zulia', label: 'Zulia', qty: 2 },
      ],
      byName: 'Barra',
      atIso: NOW,
    });
    assert.equal(r1.ok, true);
    assert.equal(r1.nextDelivered, 4);
    assert.equal(r1.beerDeductions.length, 2);

    const overflow = applyToboDeliveryRound({
      currentDelivered: r1.nextDelivered,
      totalUnits: 10,
      allowedBeerIds: TOBO_12_BEER_IDS,
      beers: [{ productId: 'prod_polar_pilsen', label: 'Polar Pilsen', qty: 7 }],
      byName: 'Barra',
      atIso: NOW,
    });
    assert.equal(overflow.ok, false);

    const verde = applyToboDeliveryRound({
      currentDelivered: 0,
      totalUnits: 10,
      allowedBeerIds: TOBO_14_VERDE_BEER_IDS,
      beers: [{ productId: 'prod_solera_verde', label: 'Solera Verde', qty: 5 }],
      byName: 'Barra',
      atIso: NOW,
    });
    assert.equal(verde.ok, true);
    assert.equal(verde.nextDelivered, 5);

    const toboItem: TabItem = {
      lineId: 'l_tobo',
      productId: 'prod_tobo_mixto_12',
      nombre: 'Tobo x10 ($12)',
      precioUsd: 12,
      cantidad: 1,
      isTobo: true,
      toboTotal: 10,
      toboDelivered: 4,
    };
    const deltas = computeItemsStockDeltas([toboItem], []);
    assert.equal(deltas.productDeltas.has('prod_tobo_mixto_12'), false);
  });
});
