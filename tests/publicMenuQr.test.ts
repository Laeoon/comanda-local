import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildPublicMenuDocument,
  getPublicMenuUrl,
  isPublicMenuRoute,
} from '../src/data/publicMenu.ts';
import { generateQrSvg } from '../src/utils/qr.ts';
import type { Product, StockItem } from '../src/types.ts';

const NOW = '2026-12-30T17:00:00.000Z';

describe('Public QR menu projection (publicMenu/current)', () => {
  it('excludes OFF / cascade-OFF products and options and strips internal stock/usage fields', () => {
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
        id: 'stk_batata',
        area: 'cocina',
        nombre: 'Pan de Batata',
        unidad: 'uds',
        stock: 0,
        stockMinimo: 1,
        available: false,
        trackingMode: 'toggle',
        updatedAt: NOW,
      },
    ];

    const products: Product[] = [
      {
        id: 'prod_mojito',
        nombre: 'Mojito',
        categoria: 'Cócteles',
        precioUsd: 3.5,
        stock: 10,
        stockMinimo: 2,
        usageCount: 99,
        available: true,
        station: 'barra',
      },
      {
        id: 'prod_burger',
        nombre: 'Hamburguesa Premium',
        categoria: 'Hamburguesas',
        precioUsd: 8,
        stock: 20,
        stockMinimo: 5,
        usageCount: 50,
        available: true,
        station: 'cocina',
        description: 'Pan brioche o batata.',
        optionGroups: [
          {
            id: 'g_pan',
            label: 'Pan',
            requiredCount: 1,
            choices: [
              { id: 'c_brioche', label: 'Brioche' },
              { id: 'c_batata', label: 'Batata', stockId: 'stk_batata' },
            ],
          },
        ],
      },
    ];

    const doc = buildPublicMenuDocument(
      { businessName: 'PLAY · CAFÉ', bcvRate: 52.4 },
      products,
      stockItems,
      NOW,
    );

    assert.equal(doc.businessName, 'PLAY · CAFÉ');
    assert.equal(doc.bcvRate, 52.4);
    assert.equal(doc.items.length, 1);
    assert.equal(doc.items[0].id, 'prod_burger');
    assert.deepEqual(doc.items[0].optionGroups?.[0].choices, [{ label: 'Brioche' }]);
    assert.equal('stock' in doc.items[0], false);
    assert.equal('usageCount' in doc.items[0], false);
  });

  it('falls back legacy Comanda Local to PLAY · CAFÉ and removes filler UI copy and serif fonts', async () => {
    const { resolvePublicBrandName } = await import('../src/data/publicMenu.ts');
    assert.equal(resolvePublicBrandName('Comanda Local'), 'PLAY · CAFÉ');
    assert.equal(resolvePublicBrandName(''), 'PLAY · CAFÉ');
    assert.equal(resolvePublicBrandName('PLAY · CAFÉ'), 'PLAY · CAFÉ');
    assert.equal(resolvePublicBrandName('Otro Local'), 'Otro Local');

    const fs = await import('node:fs');
    const source = fs.readFileSync(
      new URL('../src/views/PublicMenuView.tsx', import.meta.url),
      'utf8',
    );
    assert.equal(/bcv-badge|formatRate|\bBCV\b/i.test(source), false);
    assert.equal(/Carta en vivo|Carta digital actualizada|Actualizar carta|opción|opciones/i.test(source), false);
    assert.equal(source.includes('placeholder="Buscar en el menú..."'), true);
    assert.equal(source.includes('formatUsd('), true);
    assert.equal(source.includes('formatBs('), true);

    const css = fs.readFileSync(
      new URL('../src/styles/public-menu.css', import.meta.url),
      'utf8',
    );
    assert.equal(/(?<!sans-)serif|Georgia|Palatino|Iowan/i.test(css), false);
    assert.equal(css.includes('backdrop-filter'), true);
    assert.equal(css.includes('mask-image'), true);
    assert.equal(css.toLowerCase().includes('#df5757'), true);
  });

  it('builds and detects ?menu=1 URL cleanly', () => {
    const url = getPublicMenuUrl('https://laeoon.github.io', '/comanda-local/');
    assert.equal(url, 'https://laeoon.github.io/comanda-local/?menu=1');
    assert.equal(isPublicMenuRoute('?menu=1', ''), true);
    assert.equal(isPublicMenuRoute('', '#/menu'), true);
    assert.equal(isPublicMenuRoute('?other=1', ''), false);
  });
});

describe('Zero-dependency QR SVG generator', () => {
  it('generates a valid Version 4 (33x33) QR matrix and SVG markup for the production URL', () => {
    const qr = generateQrSvg('https://laeoon.github.io/comanda-local/?menu=1');
    assert.equal(qr.size, 33);
    assert.equal(qr.modules.length, 33);
    assert.equal(qr.modules[0].length, 33);
    // Top-left finder corner must be dark
    assert.equal(qr.modules[0][0], true);
    assert.equal(qr.modules[6][6], true);
    assert.equal(qr.modules[3][3], true);
    assert.match(qr.svgMarkup, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(qr.svgMarkup, /viewBox="0 0 41 41"/);
  });
});
