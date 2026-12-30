import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeItemsStockDeltas } from '../src/data/inventory.ts';
import { buildV2CatalogAndStockUpgrade } from '../src/data/starterStock.ts';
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

  it('builds idempotent V2 Tobos & separated Chicken/Tenders starter stock upgrade', () => {
    const legacyProducts: Product[] = [
      { id: 'live_pilsen', nombre: 'Polar Pilsen', categoria: 'Cervezas', precioUsd: 1.3, stock: 24, stockMinimo: 6, usageCount: 10, available: true, station: 'barra', isQuickBeer: true },
      { id: 'live_light', nombre: 'Polar Light', categoria: 'Cervezas', precioUsd: 1.3, stock: 24, stockMinimo: 6, usageCount: 10, available: true, station: 'barra', isQuickBeer: true },
      { id: 'live_zulia', nombre: 'Zulia', categoria: 'Cervezas', precioUsd: 1.3, stock: 24, stockMinimo: 6, usageCount: 10, available: true, station: 'barra', isQuickBeer: true },
      { id: 'live_azul', nombre: 'Solera Azul', categoria: 'Cervezas', precioUsd: 1.3, stock: 24, stockMinimo: 6, usageCount: 10, available: true, station: 'barra', isQuickBeer: true },
      { id: 'live_verde', nombre: 'Solera Verde', categoria: 'Cervezas', precioUsd: 1.5, stock: 18, stockMinimo: 6, usageCount: 5, available: true, station: 'barra', isQuickBeer: true },
      { id: 'old_tobo_pilsen', nombre: 'Tobo 10 Polar Pilsen', categoria: 'Tobos', precioUsd: 12, stock: 99, stockMinimo: 0, usageCount: 2, available: true },
      { id: 'old_tobo_verde', nombre: 'Tobo 10 Soleras Verdes', categoria: 'Tobos', precioUsd: 14, stock: 99, stockMinimo: 0, usageCount: 2, available: true },
      { id: 'live_doble', nombre: 'Hamburguesa Doble Play', categoria: 'Hamburguesas', precioUsd: 10, stock: 10, stockMinimo: 2, usageCount: 4, available: true, station: 'cocina' },
      { id: 'live_tender', nombre: 'Tender de Pollo + Papas', categoria: 'Snacks', precioUsd: 7, stock: 10, stockMinimo: 2, usageCount: 3, available: true, station: 'cocina' },
      { id: 'live_papas', nombre: 'Papas Fritas (150g)', categoria: 'Snacks', precioUsd: 2.8, stock: 20, stockMinimo: 4, usageCount: 6, available: true, station: 'cocina' },
    ];

    const upgrade = buildV2CatalogAndStockUpgrade(legacyProducts, [], NOW);
    assert.equal(upgrade.hasPendingUpgrade, true);

    const tobo12 = upgrade.productsToUpsert.find((p) => p.id === 'prod_tobo_mixto_12');
    assert.ok(tobo12 && tobo12.isTobo && tobo12.toboUnits === 10);
    assert.deepEqual(tobo12.toboBeerIds, ['live_pilsen', 'live_light', 'live_zulia', 'live_azul']);

    const toboVerde = upgrade.productsToUpsert.find((p) => p.id === 'old_tobo_verde');
    assert.ok(toboVerde && toboVerde.isTobo);
    assert.deepEqual(toboVerde.toboBeerIds, ['live_verde']);

    const disabledOld = upgrade.productsToUpsert.find((p) => p.id === 'old_tobo_pilsen');
    assert.equal(disabledOld?.available, false);

    // Check separated Pollo plancha vs Pollo crispy & Tenders + Papas deductions
    const stkPlancha = upgrade.stockItemsToCreate.find((s) => s.id === 'stk_cocina_pollo_plancha');
    const stkCrispy = upgrade.stockItemsToCreate.find((s) => s.id === 'stk_cocina_pollo_crispy');
    const stkTenders = upgrade.stockItemsToCreate.find((s) => s.id === 'stk_cocina_tenders');
    const stkPapas = upgrade.stockItemsToCreate.find((s) => s.id === 'stk_cocina_papas');
    assert.ok(stkPlancha && stkCrispy && stkTenders && stkPapas);

    // Tender de Pollo + Papas deducts -1 Tenders AND -1 Papas fritas
    const tenderDeltas = computeItemsStockDeltas(
      [{ lineId: 'lt', productId: 'live_tender', nombre: 'Tender de Pollo + Papas', precioUsd: 7, cantidad: 1 }],
      upgrade.stockItemsToCreate,
    );
    assert.equal(tenderDeltas.stockItemDeltas.get('stk_cocina_tenders'), 1);
    assert.equal(tenderDeltas.stockItemDeltas.get('stk_cocina_papas'), 1);

    // Doble Play mixed (1 Carne + 1 Pollo crispy + Pan brioche) deducts exact counts
    const dobleDeltas = computeItemsStockDeltas(
      [
        {
          lineId: 'ld',
          productId: 'live_doble',
          nombre: 'Hamburguesa Doble Play',
          precioUsd: 10,
          cantidad: 1,
          selectedOptions: [
            { groupId: 'grp_pan', groupLabel: 'Pan', choiceId: 'pan_brioche', label: 'Brioche', qty: 1, stockId: 'stk_cocina_pan_brioche', qtyPerUnit: 1 },
            { groupId: 'grp_proteinas_2', groupLabel: 'Proteínas (2)', choiceId: 'prot_carne', label: 'Carne', qty: 1, stockId: 'stk_cocina_carne', qtyPerUnit: 1 },
            { groupId: 'grp_proteinas_2', groupLabel: 'Proteínas (2)', choiceId: 'prot_pollo_frito', label: 'Pollo crispy', qty: 1, stockId: 'stk_cocina_pollo_crispy', qtyPerUnit: 1 },
          ],
        },
      ],
      upgrade.stockItemsToCreate,
    );
    assert.equal(dobleDeltas.stockItemDeltas.get('stk_cocina_carne'), 1);
    assert.equal(dobleDeltas.stockItemDeltas.get('stk_cocina_pollo_crispy'), 1);
    assert.equal(dobleDeltas.stockItemDeltas.get('stk_cocina_pan_brioche'), 1);
    assert.equal(dobleDeltas.stockItemDeltas.get('stk_cocina_pollo_plancha'), undefined);

    // Re-running after applying is fully idempotent
    const upsertMap = new Map(upgrade.productsToUpsert.map((p) => [p.id, p]));
    const existingIds = new Set(legacyProducts.map((p) => p.id));
    const appliedProducts = [
      ...legacyProducts.map((p) => upsertMap.get(p.id) ?? p),
      ...upgrade.productsToUpsert.filter((p) => !existingIds.has(p.id)),
    ];
    const secondPass = buildV2CatalogAndStockUpgrade(
      appliedProducts,
      upgrade.stockItemsToCreate,
      NOW,
    );
    assert.equal(secondPass.hasPendingUpgrade, false);
  });

  it('includes Chuleta in Sweet Temptations options and upgrades legacy labels', () => {
    const canonical = getDefaultOptionGroupsForProductId('prod_burger_sweet_temptations');
    assert.ok(canonical);
    const polloGroup = canonical.find((g) => g.id === 'grp_pollo_sweet');
    assert.ok(polloGroup);
    assert.match(polloGroup.label, /Chuleta/i);
    assert.equal(
      polloGroup.choices.every((c) => /Chuleta/i.test(c.label)),
      true,
    );

    const legacySweet: Product[] = [
      {
        id: 'live_sweet',
        nombre: 'Hamburguesa Sweet Temptations',
        categoria: 'Hamburguesas',
        precioUsd: 11,
        stock: 10,
        stockMinimo: 2,
        usageCount: 3,
        available: true,
        station: 'cocina',
        optionGroups: [
          {
            id: 'grp_pollo_sweet',
            label: 'Preparación del pollo',
            requiredCount: 1,
            choices: [
              { id: 'prot_pollo_plancha', label: 'Pollo a la plancha' },
              { id: 'prot_pollo_frito', label: 'Pollo frito' },
            ],
          },
        ],
      },
    ];
    const upgrade = buildV2CatalogAndStockUpgrade(legacySweet, [], NOW);
    const patched = upgrade.productsToUpsert.find((p) => p.id === 'live_sweet');
    assert.ok(patched);
    assert.match(patched.description ?? '', /chuleta/i);
    const upgradedGrp = patched.optionGroups?.find((g) => g.id === 'grp_pollo_sweet');
    assert.equal(upgradedGrp?.label, 'Pollo + Chuleta');
    assert.equal(upgradedGrp?.choices[0].label, 'Pollo a la plancha + Chuleta');
    assert.equal(upgradedGrp?.choices[1].label, 'Pollo crispy + Chuleta');
  });
});
