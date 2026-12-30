import { getEffectiveProductAvailability, getStockTrackingMode } from './inventory.ts';
import type {
  Product,
  ProductOptionChoice,
  ProductOptionGroup,
  SelectedProductOption,
  StockItem,
  ToboRoundBeer,
  ToboRoundEntry,
} from '../types.ts';
import { round2 } from '../utils/format.ts';

export const TOBO_12_BEER_IDS = [
  'prod_polar_pilsen',
  'prod_polar_light',
  'prod_zulia',
  'prod_solera_azul',
] as const;

export const TOBO_14_VERDE_BEER_IDS = ['prod_solera_verde'] as const;

const BREAD_GROUP: ProductOptionGroup = {
  id: 'grp_pan',
  label: 'Pan',
  requiredCount: 1,
  allowRepeat: false,
  choices: [
    { id: 'pan_brioche', label: 'Brioche', stockId: 'stk_cocina_pan_brioche', qtyPerUnit: 1 },
    { id: 'pan_batata', label: 'Batata', stockId: 'stk_cocina_pan_batata', qtyPerUnit: 1 },
  ],
};

function makeBreadGroup(): ProductOptionGroup {
  return {
    ...BREAD_GROUP,
    choices: BREAD_GROUP.choices.map((c) => ({ ...c })),
  };
}

export function getDefaultOptionGroupsForProductId(
  productId: string,
): ProductOptionGroup[] | undefined {
  switch (productId) {
    case 'prod_burger_premium':
      return [
        makeBreadGroup(),
        {
          id: 'grp_proteina',
          label: 'Proteína',
          requiredCount: 1,
          allowRepeat: false,
          choices: [
            { id: 'prot_carne', label: 'Carne', stockId: 'stk_cocina_carne', qtyPerUnit: 1 },
            {
              id: 'prot_pollo_plancha',
              label: 'Pollo a la plancha',
              stockId: 'stk_cocina_pollo_plancha',
              qtyPerUnit: 1,
            },
            {
              id: 'prot_pollo_frito',
              label: 'Pollo crispy',
              stockId: 'stk_cocina_pollo_crispy',
              qtyPerUnit: 1,
            },
            { id: 'prot_chuleta', label: 'Chuleta', stockId: 'stk_cocina_chuleta', qtyPerUnit: 1 },
          ],
        },
      ];
    case 'prod_burger_hot_candy':
      return [
        makeBreadGroup(),
        {
          id: 'grp_proteina',
          label: 'Proteína',
          requiredCount: 1,
          allowRepeat: false,
          choices: [
            { id: 'prot_carne', label: 'Carne', stockId: 'stk_cocina_carne', qtyPerUnit: 1 },
            {
              id: 'prot_pollo_plancha',
              label: 'Pollo a la plancha',
              stockId: 'stk_cocina_pollo_plancha',
              qtyPerUnit: 1,
            },
            {
              id: 'prot_pollo_frito',
              label: 'Pollo crispy',
              stockId: 'stk_cocina_pollo_crispy',
              qtyPerUnit: 1,
            },
          ],
        },
      ];
    case 'prod_burger_doble_play':
      return [
        makeBreadGroup(),
        {
          id: 'grp_proteinas_2',
          label: 'Proteínas (2)',
          requiredCount: 2,
          allowRepeat: true,
          choices: [
            { id: 'prot_carne', label: 'Carne', stockId: 'stk_cocina_carne', qtyPerUnit: 1 },
            {
              id: 'prot_pollo_plancha',
              label: 'Pollo a la plancha',
              stockId: 'stk_cocina_pollo_plancha',
              qtyPerUnit: 1,
            },
            {
              id: 'prot_pollo_frito',
              label: 'Pollo crispy',
              stockId: 'stk_cocina_pollo_crispy',
              qtyPerUnit: 1,
            },
          ],
        },
      ];
    case 'prod_burger_sweet_temptations':
      return [
        makeBreadGroup(),
        {
          id: 'grp_pollo_sweet',
          label: 'Pollo + Chuleta',
          requiredCount: 1,
          allowRepeat: false,
          choices: [
            {
              id: 'prot_pollo_plancha',
              label: 'Pollo a la plancha + Chuleta',
              stockId: 'stk_cocina_pollo_plancha',
              qtyPerUnit: 1,
            },
            {
              id: 'prot_pollo_frito',
              label: 'Pollo crispy + Chuleta',
              stockId: 'stk_cocina_pollo_crispy',
              qtyPerUnit: 1,
            },
          ],
        },
      ];
    case 'prod_burger_triple_play':
      return [
        makeBreadGroup(),
        {
          id: 'grp_proteinas_3',
          label: 'Proteínas (3)',
          requiredCount: 3,
          allowRepeat: true,
          choices: [
            { id: 'prot_carne', label: 'Carne', stockId: 'stk_cocina_carne', qtyPerUnit: 1 },
            {
              id: 'prot_pollo_plancha',
              label: 'Pollo a la plancha',
              stockId: 'stk_cocina_pollo_plancha',
              qtyPerUnit: 1,
            },
            {
              id: 'prot_pollo_frito',
              label: 'Pollo crispy',
              stockId: 'stk_cocina_pollo_crispy',
              qtyPerUnit: 1,
            },
          ],
        },
      ];
    case 'prod_tequenos':
      return [
        {
          id: 'grp_tequeno_sabores',
          label: 'Sabores (x6)',
          requiredCount: 6,
          allowRepeat: true,
          choices: [
            { id: 'teq_queso', label: 'Queso', stockId: 'stk_cocina_teq_queso', qtyPerUnit: 1 },
            {
              id: 'teq_pepperoni',
              label: 'Pepperoni',
              stockId: 'stk_cocina_teq_pepperoni',
              qtyPerUnit: 1,
            },
            {
              id: 'teq_chistorra',
              label: 'Chistorra',
              stockId: 'stk_cocina_teq_chistorra',
              qtyPerUnit: 1,
            },
            {
              id: 'teq_tocineta',
              label: 'Tocineta',
              stockId: 'stk_cocina_teq_tocineta',
              qtyPerUnit: 1,
            },
          ],
        },
      ];
    default:
      return undefined;
  }
}

export function isOptionChoiceAvailable(
  choice: ProductOptionChoice,
  products: readonly Product[],
  stockItems: readonly StockItem[],
): boolean {
  if (choice.stockId) {
    const stk = stockItems.find((s) => s.id === choice.stockId);
    if (stk && getStockTrackingMode(stk) === 'toggle' && !stk.available) {
      return false;
    }
  }
  if (choice.productId) {
    const prod = products.find((p) => p.id === choice.productId);
    if (prod && !getEffectiveProductAvailability(prod, stockItems).available) {
      return false;
    }
  }
  return true;
}

export function isOptionGroupSatisfied(
  group: ProductOptionGroup,
  countsByChoiceId: Record<string, number>,
): boolean {
  const required = Math.max(1, Math.floor(group.requiredCount));
  let sum = 0;
  for (const choice of group.choices) {
    const q = Math.max(0, Math.floor(countsByChoiceId[choice.id] ?? 0));
    sum += q;
  }
  return sum === required;
}

export function computeOptionPriceDeltaUsd(
  selectedOptions?: readonly SelectedProductOption[],
): number {
  if (!selectedOptions || selectedOptions.length === 0) return 0;
  let total = 0;
  for (const opt of selectedOptions) {
    const delta = opt.priceDeltaUsd ?? 0;
    if (Number.isFinite(delta) && delta !== 0) {
      total += delta * opt.qty;
    }
  }
  return round2(total);
}

export function formatSelectedOptionsSummary(
  selectedOptions?: readonly SelectedProductOption[],
): string {
  if (!selectedOptions || selectedOptions.length === 0) return '';
  const byGroup = new Map<string, SelectedProductOption[]>();
  for (const opt of selectedOptions) {
    if (opt.qty <= 0) continue;
    const list = byGroup.get(opt.groupId) ?? [];
    list.push(opt);
    byGroup.set(opt.groupId, list);
  }
  const parts: string[] = [];
  for (const opts of byGroup.values()) {
    const totalQty = opts.reduce((s, o) => s + o.qty, 0);
    if (totalQty === 1 && opts.length === 1) {
      parts.push(opts[0].label);
    } else {
      parts.push(opts.map((o) => `${o.qty} ${o.label}`).join(', '));
    }
  }
  return parts.join(' · ');
}

export function formatToboProgressSummary(delivered = 0, total = 10): string {
  return `Tobo ${Math.min(delivered, total)}/${total} entregadas`;
}

export interface AppliedToboRoundResult {
  ok: boolean;
  error?: string;
  nextDelivered: number;
  round?: ToboRoundEntry;
  beerDeductions: Array<{ productId: string; qty: number }>;
}

export function applyToboDeliveryRound(params: {
  currentDelivered: number;
  totalUnits: number;
  allowedBeerIds: readonly string[];
  beers: readonly ToboRoundBeer[];
  byName: string;
  atIso: string;
}): AppliedToboRoundResult {
  const { currentDelivered, totalUnits, allowedBeerIds, beers, byName, atIso } = params;
  const remaining = Math.max(0, totalUnits - currentDelivered);
  const allowedSet = new Set(allowedBeerIds);
  const cleanBeers: ToboRoundBeer[] = [];
  let sum = 0;

  for (const b of beers) {
    const q = Math.floor(b.qty);
    if (q <= 0) continue;
    if (!allowedSet.has(b.productId)) {
      return {
        ok: false,
        error: `${b.label} no pertenece a este tipo de tobo.`,
        nextDelivered: currentDelivered,
        beerDeductions: [],
      };
    }
    cleanBeers.push({ productId: b.productId, label: b.label, qty: q });
    sum += q;
  }

  if (sum === 0) {
    return {
      ok: false,
      error: 'Selecciona al menos 1 cerveza para entregar.',
      nextDelivered: currentDelivered,
      beerDeductions: [],
    };
  }

  if (sum > remaining) {
    return {
      ok: false,
      error: `Solo quedan ${remaining} cerveza${remaining === 1 ? '' : 's'} por entregar.`,
      nextDelivered: currentDelivered,
      beerDeductions: [],
    };
  }

  return {
    ok: true,
    nextDelivered: currentDelivered + sum,
    round: {
      at: atIso,
      byName,
      beers: cleanBeers,
    },
    beerDeductions: cleanBeers.map((b) => ({ productId: b.productId, qty: b.qty })),
  };
}
