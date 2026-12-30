import { getDefaultOptionGroupsForProductId } from './options.ts';
import type { Product, ProductOptionGroup, StockItem, StockProductLink } from '../types.ts';
import { normalizeText } from '../utils/format.ts';

export interface V2CatalogUpgradeResult {
  productsToUpsert: Product[];
  stockItemsToCreate: StockItem[];
  hasPendingUpgrade: boolean;
  summary: {
    toboCreatedOrUpdated: number;
    legacyTobosDisabled: number;
    optionGroupsUpdated: number;
    stockItemsCreated: number;
  };
}

function findProductByIdOrName(
  products: readonly Product[],
  preferredId: string,
  namePredicates: ReadonlyArray<(normName: string) => boolean>,
): Product | undefined {
  const byId = products.find((p) => p.id === preferredId);
  if (byId) return byId;
  for (const pred of namePredicates) {
    const match = products.find((p) => pred(normalizeText(p.nombre)));
    if (match) return match;
  }
  return undefined;
}

function dedupeLinks(links: readonly StockProductLink[]): StockProductLink[] {
  const map = new Map<string, number>();
  for (const l of links) {
    if (!l.productId || !Number.isFinite(l.qty) || l.qty <= 0) continue;
    map.set(l.productId, l.qty);
  }
  return Array.from(map.entries()).map(([productId, qty]) => ({ productId, qty }));
}

function mergeDefaultLinksIntoGroups(
  existing: readonly ProductOptionGroup[],
  canonical: readonly ProductOptionGroup[],
): { groups: ProductOptionGroup[]; changed: boolean } {
  let changed = false;
  const canonByChoiceId = new Map<string, { stockId?: string; qtyPerUnit?: number }>();
  for (const g of canonical) {
    for (const c of g.choices) {
      if (c.stockId) {
        canonByChoiceId.set(c.id, { stockId: c.stockId, qtyPerUnit: c.qtyPerUnit });
      }
    }
  }
  const next = existing.map((g) => ({
    ...g,
    choices: g.choices.map((c) => {
      const def = canonByChoiceId.get(c.id);
      if (def?.stockId && !c.stockId) {
        changed = true;
        return {
          ...c,
          stockId: def.stockId,
          qtyPerUnit: c.qtyPerUnit ?? def.qtyPerUnit ?? 1,
        };
      }
      return c;
    }),
  }));
  return { groups: next, changed };
}

/**
 * Pure, idempotent upgrade plan that:
 * 1) Ensures mixed `Tobo x10 ($12)` and `Tobo 10 Solera Verde ($14)` use round-based beer tracking
 *    using REAL live beer product IDs, and turns legacy individual $12 tobos OFF (keeps history).
 * 2) Populates editable DIY optionGroups on burgers/tequenos (linking stock IDs without clobbering user edits).
 * 3) Creates missing starter Kitchen (counted, separating Pollo plancha / Pollo crispy / Tenders + Papas)
 *    and Bar (toggle Hay/No hay cascade OFF) stockItems.
 */
export function buildV2CatalogAndStockUpgrade(
  products: readonly Product[],
  stockItems: readonly StockItem[],
  nowIso = new Date().toISOString(),
): V2CatalogUpgradeResult {
  const existingStockIds = new Set(stockItems.map((s) => s.id));
  const existingStockNames = new Set(stockItems.map((s) => normalizeText(s.nombre)));
  const productUpsertMap = new Map<string, Product>();

  let toboCreatedOrUpdated = 0;
  let legacyTobosDisabled = 0;
  let optionGroupsUpdated = 0;

  // 1. Resolve live beer IDs dynamically from catalog
  const pilsen = findProductByIdOrName(products, 'prod_polar_pilsen', [
    (n) => n === 'polar pilsen',
    (n) => n.includes('pilsen') && !n.includes('tobo'),
  ]);
  const light = findProductByIdOrName(products, 'prod_polar_light', [
    (n) => n === 'polar light',
    (n) => n.includes('polar light') && !n.includes('tobo'),
  ]);
  const zulia = findProductByIdOrName(products, 'prod_zulia', [
    (n) => n === 'zulia',
    (n) => n.includes('zulia') && !n.includes('lata') && !n.includes('tobo'),
  ]);
  const soleraAzul = findProductByIdOrName(products, 'prod_solera_azul', [
    (n) => n === 'solera azul',
    (n) => n.includes('solera azul') && !n.includes('tobo'),
  ]);
  const soleraVerde = findProductByIdOrName(products, 'prod_solera_verde', [
    (n) => n === 'solera verde',
    (n) => n.includes('solera verde') && !n.includes('tobo'),
  ]);

  const tobo12BeerIds = [pilsen, light, zulia, soleraAzul]
    .filter((p): p is Product => Boolean(p))
    .map((p) => p.id);
  const tobo14BeerIds = soleraVerde ? [soleraVerde.id] : [];

  // Unified Tobo x10 ($12)
  const existingTobo12 = findProductByIdOrName(products, 'prod_tobo_mixto_12', [
    (n) => n.includes('tobo') && n.includes('12'),
    (n) => n === 'tobo x10 ($12)',
  ]);
  if (!existingTobo12) {
    productUpsertMap.set('prod_tobo_mixto_12', {
      id: 'prod_tobo_mixto_12',
      nombre: 'Tobo x10 ($12)',
      categoria: 'Tobos',
      precioUsd: 12,
      stock: 99,
      stockMinimo: 0,
      usageCount: 0,
      available: true,
      station: 'barra',
      isQuickBeer: true,
      isTobo: true,
      toboUnits: 10,
      toboBeerIds: tobo12BeerIds.length > 0 ? tobo12BeerIds : [
        'prod_polar_pilsen',
        'prod_polar_light',
        'prod_zulia',
        'prod_solera_azul',
      ],
      description: '10 cervezas a elegir o mezclar: Pilsen, Light, Zulia o Solera Azul.',
    });
    toboCreatedOrUpdated += 1;
  } else if (
    !existingTobo12.isTobo ||
    !existingTobo12.toboUnits ||
    !existingTobo12.toboBeerIds?.length ||
    existingTobo12.available === false
  ) {
    productUpsertMap.set(existingTobo12.id, {
      ...existingTobo12,
      available: true,
      isQuickBeer: true,
      isTobo: true,
      toboUnits: existingTobo12.toboUnits ?? 10,
      toboBeerIds:
        existingTobo12.toboBeerIds && existingTobo12.toboBeerIds.length > 0
          ? existingTobo12.toboBeerIds
          : tobo12BeerIds,
    });
    toboCreatedOrUpdated += 1;
  }

  // Separate Tobo 10 Solera Verde ($14)
  const existingToboVerde = findProductByIdOrName(products, 'prod_tobo_solera_verde', [
    (n) => n.includes('tobo') && n.includes('verde'),
  ]);
  if (!existingToboVerde) {
    productUpsertMap.set('prod_tobo_solera_verde', {
      id: 'prod_tobo_solera_verde',
      nombre: 'Tobo 10 Solera Verde ($14)',
      categoria: 'Tobos',
      precioUsd: 14,
      stock: 99,
      stockMinimo: 0,
      usageCount: 0,
      available: true,
      station: 'barra',
      isQuickBeer: true,
      isTobo: true,
      toboUnits: 10,
      toboBeerIds: tobo14BeerIds.length > 0 ? tobo14BeerIds : ['prod_solera_verde'],
      description: '10 Soleras Verdes (entregadas completas o por rondas).',
    });
    toboCreatedOrUpdated += 1;
  } else if (
    !existingToboVerde.isTobo ||
    !existingToboVerde.toboUnits ||
    !existingToboVerde.toboBeerIds?.length
  ) {
    productUpsertMap.set(existingToboVerde.id, {
      ...existingToboVerde,
      isQuickBeer: true,
      isTobo: true,
      toboUnits: existingToboVerde.toboUnits ?? 10,
      toboBeerIds:
        existingToboVerde.toboBeerIds && existingToboVerde.toboBeerIds.length > 0
          ? existingToboVerde.toboBeerIds
          : tobo14BeerIds,
    });
    toboCreatedOrUpdated += 1;
  }

  // Disable legacy individual $12 tobos so sales history stays intact
  const unifiedIds = new Set([
    existingTobo12?.id ?? 'prod_tobo_mixto_12',
    existingToboVerde?.id ?? 'prod_tobo_solera_verde',
  ]);
  for (const prod of products) {
    if (unifiedIds.has(prod.id)) continue;
    const norm = normalizeText(prod.nombre);
    const isLegacy12Tobo =
      norm.includes('tobo') &&
      !norm.includes('verde') &&
      (norm.includes('pilsen') ||
        norm.includes('polar light') ||
        norm.includes('zulia') ||
        norm.includes('solera azul') ||
        norm.includes('soleras azules'));
    if (isLegacy12Tobo && prod.available !== false) {
      const current = productUpsertMap.get(prod.id) ?? prod;
      productUpsertMap.set(prod.id, { ...current, available: false });
      legacyTobosDisabled += 1;
    }
  }

  // 2. Option groups for burgers & tequeños (with starter stock links)
  const optionTargets: Array<{ id: string; match: (n: string) => boolean }> = [
    { id: 'prod_burger_premium', match: (n) => n.includes('hamburguesa') && n.includes('premium') },
    { id: 'prod_burger_hot_candy', match: (n) => n.includes('hot candy') },
    { id: 'prod_burger_doble_play', match: (n) => n.includes('doble play') },
    { id: 'prod_burger_sweet_temptations', match: (n) => n.includes('sweet temptation') },
    { id: 'prod_burger_triple_play', match: (n) => n.includes('triple play') },
    { id: 'prod_tequenos', match: (n) => n.includes('tequeno') },
  ];

  for (const target of optionTargets) {
    const prod = findProductByIdOrName(products, target.id, [target.match]);
    const canonical = getDefaultOptionGroupsForProductId(target.id);
    if (!prod || !canonical) continue;
    if (!prod.optionGroups || prod.optionGroups.length === 0) {
      const current = productUpsertMap.get(prod.id) ?? prod;
      productUpsertMap.set(prod.id, { ...current, optionGroups: canonical });
      optionGroupsUpdated += 1;
    } else {
      const merged = mergeDefaultLinksIntoGroups(prod.optionGroups, canonical);
      let finalGroups = merged.groups;
      let changed = merged.changed;
      if (target.id === 'prod_burger_sweet_temptations') {
        finalGroups = finalGroups.map((g) => {
          if (g.id !== 'grp_pollo_sweet') return g;
          const nextLabel = g.label.toLowerCase().includes('chuleta') ? g.label : 'Pollo + Chuleta';
          if (nextLabel !== g.label) changed = true;
          const nextChoices = g.choices.map((c) => {
            if (c.label.toLowerCase().includes('chuleta')) return c;
            if (c.id === 'prot_pollo_plancha') {
              changed = true;
              return { ...c, label: 'Pollo a la plancha + Chuleta' };
            }
            if (c.id === 'prot_pollo_frito') {
              changed = true;
              return { ...c, label: 'Pollo crispy + Chuleta' };
            }
            return c;
          });
          return { ...g, label: nextLabel, choices: nextChoices };
        });
      }
      const needsSweetDesc =
        target.id === 'prod_burger_sweet_temptations' && !prod.description?.trim();
      if (changed || needsSweetDesc) {
        const current = productUpsertMap.get(prod.id) ?? prod;
        productUpsertMap.set(prod.id, {
          ...current,
          optionGroups: finalGroups,
          ...(needsSweetDesc
            ? { description: 'Pollo (plancha o crispy) y chuleta en pan brioche o batata.' }
            : {}),
        });
        optionGroupsUpdated += 1;
      }
    }
  }

  // 3. Starter DIY Kitchen (counted) & Bar (toggle Hay/No hay) stockItems
  const sweetTempt = findProductByIdOrName(products, 'prod_burger_sweet_temptations', [
    (n) => n.includes('sweet temptation'),
  ]);
  const tenderProd = findProductByIdOrName(products, 'prod_tender_pollo', [
    (n) => n.includes('tender'),
  ]);
  const papasProd = findProductByIdOrName(products, 'prod_papas_fritas', [
    (n) => n.includes('papas fritas') && !n.includes('agrega'),
  ]);
  const comboPapasProd = findProductByIdOrName(products, 'prod_combo_papas', [
    (n) => n.includes('agrega papas'),
  ]);

  const mojito = findProductByIdOrName(products, 'prod_mojito', [(n) => n.includes('mojito')]);
  const daikiri = findProductByIdOrName(products, 'prod_daikiri', [
    (n) => n.includes('daikiri') || n.includes('daiquiri'),
  ]);
  const cubaLibre = findProductByIdOrName(products, 'prod_cuba_libre', [
    (n) => n.includes('cuba libre'),
  ]);
  const shotTequila = findProductByIdOrName(products, 'prod_shot_tequila', [
    (n) => n.includes('shot tequila'),
  ]);
  const carorena = findProductByIdOrName(products, 'prod_carorena', [
    (n) => n.includes('carorena'),
  ]);
  const refrescoProducts = products.filter((p) => {
    const n = normalizeText(p.nombre);
    return n.includes('refresco') || n.includes('coca-cola') || n.includes('cuba libre');
  });
  const sodaProducts = products.filter((p) => normalizeText(p.nombre).includes('soda'));

  const starterDefinitions: StockItem[] = [
    // Cocina (counted — linked via optionGroups for Doble/Triple/Premium/Hot Candy/Tequeños & direct links for fixed items)
    {
      id: 'stk_cocina_carne',
      area: 'cocina',
      nombre: 'Carne',
      unidad: 'porciones',
      stock: 30,
      stockMinimo: 6,
      available: true,
      trackingMode: 'counted',
      updatedAt: nowIso,
    },
    {
      id: 'stk_cocina_pollo_plancha',
      area: 'cocina',
      nombre: 'Pollo a la plancha',
      unidad: 'porciones',
      stock: 20,
      stockMinimo: 5,
      available: true,
      trackingMode: 'counted',
      updatedAt: nowIso,
    },
    {
      id: 'stk_cocina_pollo_crispy',
      area: 'cocina',
      nombre: 'Pollo crispy',
      unidad: 'porciones',
      stock: 20,
      stockMinimo: 5,
      available: true,
      trackingMode: 'counted',
      updatedAt: nowIso,
    },
    {
      id: 'stk_cocina_chuleta',
      area: 'cocina',
      nombre: 'Chuleta',
      unidad: 'porciones',
      stock: 15,
      stockMinimo: 4,
      available: true,
      trackingMode: 'counted',
      ...(sweetTempt
        ? { linkedProducts: [{ productId: sweetTempt.id, qty: 1 }] }
        : {}),
      updatedAt: nowIso,
    },
    {
      id: 'stk_cocina_tenders',
      area: 'cocina',
      nombre: 'Tenders',
      unidad: 'porciones',
      stock: 20,
      stockMinimo: 4,
      available: true,
      trackingMode: 'counted',
      ...(tenderProd
        ? { linkedProducts: [{ productId: tenderProd.id, qty: 1 }] }
        : {}),
      updatedAt: nowIso,
    },
    {
      id: 'stk_cocina_papas',
      area: 'cocina',
      nombre: 'Papas fritas',
      unidad: 'porciones',
      stock: 30,
      stockMinimo: 6,
      available: true,
      trackingMode: 'counted',
      linkedProducts: dedupeLinks([
        ...(tenderProd ? [{ productId: tenderProd.id, qty: 1 }] : []),
        ...(papasProd ? [{ productId: papasProd.id, qty: 1 }] : []),
        ...(comboPapasProd ? [{ productId: comboPapasProd.id, qty: 1 }] : []),
      ]),
      updatedAt: nowIso,
    },
    {
      id: 'stk_cocina_pan_brioche',
      area: 'cocina',
      nombre: 'Pan brioche',
      unidad: 'uds',
      stock: 30,
      stockMinimo: 8,
      available: true,
      trackingMode: 'counted',
      updatedAt: nowIso,
    },
    {
      id: 'stk_cocina_pan_batata',
      area: 'cocina',
      nombre: 'Pan de batata',
      unidad: 'uds',
      stock: 20,
      stockMinimo: 6,
      available: true,
      trackingMode: 'counted',
      updatedAt: nowIso,
    },
    {
      id: 'stk_cocina_teq_queso',
      area: 'cocina',
      nombre: 'Tequeño queso',
      unidad: 'uds',
      stock: 36,
      stockMinimo: 12,
      available: true,
      trackingMode: 'counted',
      updatedAt: nowIso,
    },
    {
      id: 'stk_cocina_teq_pepperoni',
      area: 'cocina',
      nombre: 'Tequeño pepperoni',
      unidad: 'uds',
      stock: 24,
      stockMinimo: 12,
      available: true,
      trackingMode: 'counted',
      updatedAt: nowIso,
    },
    {
      id: 'stk_cocina_teq_chistorra',
      area: 'cocina',
      nombre: 'Tequeño chistorra',
      unidad: 'uds',
      stock: 24,
      stockMinimo: 12,
      available: true,
      trackingMode: 'counted',
      updatedAt: nowIso,
    },
    {
      id: 'stk_cocina_teq_tocineta',
      area: 'cocina',
      nombre: 'Tequeño tocineta',
      unidad: 'uds',
      stock: 24,
      stockMinimo: 12,
      available: true,
      trackingMode: 'counted',
      updatedAt: nowIso,
    },
    // Barra (toggle — Hay / No hay ON/OFF cascade)
    {
      id: 'stk_barra_limon',
      area: 'botellas',
      nombre: 'Limón',
      unidad: 'uds',
      stock: 1,
      stockMinimo: 1,
      available: true,
      trackingMode: 'toggle',
      linkedProducts: dedupeLinks([
        ...(mojito ? [{ productId: mojito.id, qty: 1 }] : []),
        ...(daikiri ? [{ productId: daikiri.id, qty: 1 }] : []),
        ...(cubaLibre ? [{ productId: cubaLibre.id, qty: 1 }] : []),
        ...(shotTequila ? [{ productId: shotTequila.id, qty: 1 }] : []),
      ]),
      updatedAt: nowIso,
    },
    {
      id: 'stk_barra_parchita',
      area: 'botellas',
      nombre: 'Parchita',
      unidad: 'uds',
      stock: 1,
      stockMinimo: 1,
      available: true,
      trackingMode: 'toggle',
      linkedProducts: dedupeLinks(
        daikiri ? [{ productId: daikiri.id, qty: 1 }] : [],
      ),
      updatedAt: nowIso,
    },
    {
      id: 'stk_barra_ron_blanco',
      area: 'botellas',
      nombre: 'Ron blanco',
      unidad: 'botellas',
      stock: 1,
      stockMinimo: 1,
      available: true,
      trackingMode: 'toggle',
      linkedProducts: dedupeLinks([
        ...(mojito ? [{ productId: mojito.id, qty: 1 }] : []),
        ...(daikiri ? [{ productId: daikiri.id, qty: 1 }] : []),
        ...(cubaLibre ? [{ productId: cubaLibre.id, qty: 1 }] : []),
      ]),
      updatedAt: nowIso,
    },
    {
      id: 'stk_barra_refresco',
      area: 'botellas',
      nombre: 'Refresco',
      unidad: 'uds',
      stock: 1,
      stockMinimo: 1,
      available: true,
      trackingMode: 'toggle',
      linkedProducts: dedupeLinks(
        refrescoProducts.map((p) => ({ productId: p.id, qty: 1 })),
      ),
      updatedAt: nowIso,
    },
    {
      id: 'stk_barra_soda',
      area: 'botellas',
      nombre: 'Soda',
      unidad: 'uds',
      stock: 1,
      stockMinimo: 1,
      available: true,
      trackingMode: 'toggle',
      linkedProducts: dedupeLinks(
        sodaProducts.map((p) => ({ productId: p.id, qty: 1 })),
      ),
      updatedAt: nowIso,
    },
    {
      id: 'stk_barra_carorena',
      area: 'botellas',
      nombre: 'Caroreña',
      unidad: 'uds',
      stock: 1,
      stockMinimo: 1,
      available: true,
      trackingMode: 'toggle',
      linkedProducts: dedupeLinks(
        carorena ? [{ productId: carorena.id, qty: 1 }] : [],
      ),
      updatedAt: nowIso,
    },
  ];

  const stockItemsToCreate = starterDefinitions.filter(
    (item) =>
      !existingStockIds.has(item.id) &&
      !existingStockNames.has(normalizeText(item.nombre)),
  );

  const productsToUpsert = Array.from(productUpsertMap.values());
  const hasPendingUpgrade =
    productsToUpsert.length > 0 || stockItemsToCreate.length > 0;

  return {
    productsToUpsert,
    stockItemsToCreate,
    hasPendingUpgrade,
    summary: {
      toboCreatedOrUpdated,
      legacyTobosDisabled,
      optionGroupsUpdated,
      stockItemsCreated: stockItemsToCreate.length,
    },
  };
}
