import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeItemsStockDeltas,
  getEffectiveProductAvailability,
  isMixerChoiceAvailable,
} from '../src/data/inventory.ts';
import type { Product, StockItem, TabItem } from '../src/types.ts';

const NOW = '2026-12-30T15:00:00.000Z';

const BURGER: Product = {
  id: 'prod_burger_premium',
  nombre: 'Hamburguesa Premium',
  categoria: 'Hamburguesas',
  precioUsd: 8,
  stock: 10,
  stockMinimo: 2,
  usageCount: 0,
  available: true,
  station: 'cocina',
};

const MOJITO: Product = {
  id: 'prod_mojito',
  nombre: 'Mojito',
  categoria: 'Cócteles',
  precioUsd: 3.5,
  stock: 10,
  stockMinimo: 2,
  usageCount: 0,
  available: true,
  station: 'barra',
};

const REFRESCO: Product = {
  id: 'prod_refresco_1l',
  nombre: 'Refresco 1L',
  categoria: 'Sin Alcohol',
  precioUsd: 2.8,
  stock: 5,
  stockMinimo: 2,
  usageCount: 0,
  available: true,
  station: 'barra',
};

describe('DIY inventory cascade availability (Hay/No hay vs Contado)', () => {
  it('blocks linked products when a toggle stock item is OFF, and ignores counted items at 0', () => {
    const stockItems: StockItem[] = [
      {
        id: 'stk_limon',
        area: 'botellas',
        nombre: 'Limón',
        unidad: 'uds',
        stock: 0,
        stockMinimo: 1,
        available: false,
        trackingMode: 'toggle',
        linkedProducts: [{ productId: 'prod_mojito', qty: 1 }],
        updatedAt: NOW,
      },
      {
        id: 'stk_pan',
        area: 'cocina',
        nombre: 'Pan Brioche',
        unidad: 'uds',
        stock: 0,
        stockMinimo: 4,
        available: true,
        trackingMode: 'counted',
        linkedProducts: [{ productId: 'prod_burger_premium', qty: 1 }],
        updatedAt: NOW,
      },
    ];

    const mojitoStatus = getEffectiveProductAvailability(MOJITO, stockItems);
    assert.equal(mojitoStatus.available, false);
    assert.deepEqual(mojitoStatus.blockedByStockNames, ['Limón']);

    const burgerStatus = getEffectiveProductAvailability(BURGER, stockItems);
    assert.equal(burgerStatus.available, true);
    assert.deepEqual(burgerStatus.blockedByStockNames, []);
  });

  it('disables bottle service mixers when their linked drink or toggle stock item is OFF', () => {
    const stockItems: StockItem[] = [
      {
        id: 'stk_refresco',
        area: 'botellas',
        nombre: 'Refresco',
        unidad: 'uds',
        stock: 0,
        stockMinimo: 1,
        available: false,
        trackingMode: 'toggle',
        linkedProducts: [{ productId: 'prod_refresco_1l', qty: 1 }],
        updatedAt: NOW,
      },
    ];

    assert.equal(
      isMixerChoiceAvailable(
        {
          id: 'mix_coca',
          label: 'Coca-Cola 1L',
          deductions: [{ productId: 'prod_refresco_1l', qty: 1 }],
        },
        [BURGER, MOJITO, REFRESCO],
        stockItems,
      ),
      false,
    );

    assert.equal(
      isMixerChoiceAvailable(
        { id: 'mix_sin', label: 'Sin mezclador', deductions: [] },
        [BURGER, MOJITO, REFRESCO],
        stockItems,
      ),
      true,
    );
  });
});

describe('computeItemsStockDeltas — linked DIY deduction & no double deduction', () => {
  it('computes decimal linked stockItem deductions and mixer deductions', () => {
    const stockItems: StockItem[] = [
      {
        id: 'stk_carne',
        area: 'cocina',
        nombre: 'Carne 150g',
        unidad: 'porciones',
        stock: 20,
        stockMinimo: 5,
        available: true,
        trackingMode: 'counted',
        linkedProducts: [{ productId: 'prod_burger_premium', qty: 1.5 }],
        updatedAt: NOW,
      },
      {
        id: 'stk_limon',
        area: 'botellas',
        nombre: 'Limón',
        unidad: 'uds',
        stock: 1,
        stockMinimo: 1,
        available: true,
        trackingMode: 'toggle',
        linkedProducts: [{ productId: 'prod_mojito', qty: 1 }],
        updatedAt: NOW,
      },
    ];

    const items: TabItem[] = [
      {
        lineId: 'l1',
        productId: 'prod_burger_premium',
        nombre: 'Hamburguesa Premium',
        precioUsd: 8,
        cantidad: 3,
      },
      {
        lineId: 'l2',
        productId: 'prod_mojito',
        nombre: 'Mojito',
        precioUsd: 3.5,
        cantidad: 2,
        mixerDeductions: [{ productId: 'prod_refresco_1l', qty: 1 }],
      },
    ];

    const deltas = computeItemsStockDeltas(items, stockItems);
    assert.equal(deltas.productDeltas.get('prod_burger_premium'), 3);
    assert.equal(deltas.productDeltas.get('prod_mojito'), 2);
    assert.equal(deltas.productDeltas.get('prod_refresco_1l'), 2);
    assert.equal(deltas.stockItemDeltas.get('stk_carne'), 4.5);
    assert.equal(deltas.stockItemDeltas.has('stk_limon'), false);
  });

  it('skips already deducted items when closing a tab after round-send deduction', () => {
    const stockItems: StockItem[] = [
      {
        id: 'stk_carne',
        area: 'cocina',
        nombre: 'Carne 150g',
        unidad: 'porciones',
        stock: 20,
        stockMinimo: 5,
        available: true,
        trackingMode: 'counted',
        linkedProducts: [{ productId: 'prod_burger_premium', qty: 1 }],
        updatedAt: NOW,
      },
    ];
    const items: TabItem[] = [
      {
        lineId: 'l1',
        productId: 'prod_burger_premium',
        nombre: 'Hamburguesa Premium',
        precioUsd: 8,
        cantidad: 2,
        stockDeducted: true,
      },
      {
        lineId: 'l2',
        productId: 'prod_mojito',
        nombre: 'Mojito',
        precioUsd: 3.5,
        cantidad: 1,
        stockDeducted: false,
      },
    ];

    const deltas = computeItemsStockDeltas(items, stockItems, { skipAlreadyDeducted: true });
    assert.equal(deltas.productDeltas.has('prod_burger_premium'), false);
    assert.equal(deltas.stockItemDeltas.has('stk_carne'), false);
    assert.equal(deltas.productDeltas.get('prod_mojito'), 1);
  });
});
