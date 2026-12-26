import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { OpenTab, Product } from '../src/types.ts';
import { buildPartialCheckoutPlan } from '../src/utils/tabSplit.ts';

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'p_burger',
    nombre: 'Hamburguesa Caribe',
    categoria: 'Hamburguesas',
    precioUsd: 8,
    stock: 20,
    stockMinimo: 5,
    usageCount: 10,
  },
  {
    id: 'p_ron',
    nombre: 'Servicio Ron',
    categoria: 'Servicios',
    precioUsd: 25,
    stock: 5,
    stockMinimo: 2,
    usageCount: 4,
  },
  {
    id: 'p_coca',
    nombre: 'Coca-Cola 1L',
    categoria: 'Sin Alcohol',
    precioUsd: 3,
    stock: 15,
    stockMinimo: 3,
    usageCount: 8,
  },
];

describe('buildPartialCheckoutPlan (Cobro Parcial)', () => {
  it('pays only the chosen modifier line, preserves delivery fee on remaining tab, and formats ticket name', () => {
    const tab: OpenTab = {
      id: 'tab_4',
      nombre: 'Mesa 4',
      serviceType: 'delivery',
      deliveryFeeUsd: 2.5,
      createdAt: '2026-12-25T20:00:00.000Z',
      updatedAt: '2026-12-25T20:10:00.000Z',
      items: [
        {
          lineId: 'line_a',
          productId: 'p_burger',
          nombre: 'Hamburguesa Caribe',
          precioUsd: 8,
          cantidad: 1,
          removed: ['cebolla'],
        },
        {
          lineId: 'line_b',
          productId: 'p_burger',
          nombre: 'Hamburguesa Caribe',
          precioUsd: 10,
          cantidad: 2,
          extras: [{ id: 'ex_bacon', label: 'Tocineta', priceUsd: 2 }],
        },
      ],
    };

    const plan = buildPartialCheckoutPlan({
      tab,
      moves: [{ lineKey: 'line_b', quantity: 1 }],
      products: SAMPLE_PRODUCTS,
      bcvRate: 50,
      payerName: 'Carlos',
    });

    assert.equal(plan.isFullClose, false);
    assert.equal(plan.totalMoved, 1);
    assert.equal(plan.deliveryFeeUsd, 0);
    assert.equal(plan.totalUsd, 10);
    assert.equal(plan.totalBs, 500);
    assert.equal(plan.ticketName, 'Mesa 4 · Carlos');
    assert.equal(plan.closedItems.length, 1);
    assert.equal(plan.closedItems[0].noteSummary, '+ Tocineta');
    assert.equal(plan.nextSourceItems.length, 2);
    assert.equal(plan.nextSourceItems[0].lineId, 'line_a');
    assert.equal(plan.nextSourceItems[1].cantidad, 1);
    assert.deepEqual(plan.soldQuantities, [{ productId: 'p_burger', sold: 1 }]);

    const unnamedPlan = buildPartialCheckoutPlan({
      tab,
      moves: [{ lineKey: 'line_a', quantity: 1 }],
      products: SAMPLE_PRODUCTS,
      bcvRate: 50,
      payerName: '   ',
    });
    assert.equal(unnamedPlan.ticketName, 'Mesa 4 (Parcial)');
  });

  it('closes the full tab and includes deliveryFeeUsd when all remaining units are selected', () => {
    const tab: OpenTab = {
      id: 'tab_del',
      nombre: 'Delivery Ana',
      serviceType: 'delivery',
      deliveryFeeUsd: 2.5,
      createdAt: '2026-12-25T20:00:00.000Z',
      updatedAt: '2026-12-25T20:10:00.000Z',
      items: [
        {
          lineId: 'line_1',
          productId: 'p_burger',
          nombre: 'Hamburguesa Caribe',
          precioUsd: 8,
          cantidad: 2,
        },
      ],
    };

    const plan = buildPartialCheckoutPlan({
      tab,
      moves: [{ lineKey: 'line_1', quantity: 2 }],
      products: SAMPLE_PRODUCTS,
      bcvRate: 50,
    });

    assert.equal(plan.isFullClose, true);
    assert.equal(plan.nextSourceItems.length, 0);
    assert.equal(plan.deliveryFeeUsd, 2.5);
    assert.equal(plan.totalUsd, 18.5);
    assert.equal(plan.totalBs, 925);
    assert.equal(plan.ticketName, 'Delivery Ana');
  });

  it('includes bottle service mixerDeductions only for the paid quantity', () => {
    const tab: OpenTab = {
      id: 'tab_vip',
      nombre: 'VIP 1',
      createdAt: '2026-12-25T20:00:00.000Z',
      updatedAt: '2026-12-25T20:10:00.000Z',
      items: [
        {
          lineId: 'line_svc',
          productId: 'p_ron',
          nombre: 'Servicio Ron',
          precioUsd: 25,
          cantidad: 2,
          mixerLabel: 'Coca-Cola 1L',
          mixerDeductions: [{ productId: 'p_coca', qty: 1 }],
        },
      ],
    };

    const plan = buildPartialCheckoutPlan({
      tab,
      moves: [{ lineKey: 'line_svc', quantity: 1 }],
      products: SAMPLE_PRODUCTS,
      bcvRate: 50,
      payerName: 'Silla 2',
    });

    assert.equal(plan.isFullClose, false);
    assert.deepEqual(plan.soldQuantities, [
      { productId: 'p_ron', sold: 1 },
      { productId: 'p_coca', sold: 1 },
    ]);
  });
});
