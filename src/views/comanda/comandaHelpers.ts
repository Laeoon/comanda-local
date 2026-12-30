import type { InitialModifierSelection } from '../../components/ItemModifierSheet';
import type { Product, TabItem } from '../../types.ts';

export type ModifyingTarget =
  | { mode: 'add'; product: Product }
  | {
      mode: 'edit';
      tabId: string;
      lineKey: string;
      product: Product;
      initialSelection: InitialModifierSelection;
    };

export interface ComandaDraftLine extends TabItem {
  lineKey: string;
  nombre: string;
  unitUsd: number;
  subtotalUsd: number;
  subtotalBs: number;
  availableStock: number;
  alreadyConfirmed: number;
  exceedsStock: boolean;
}

export interface ComandaConfirmedLine extends TabItem {
  lineKey: string;
  nombre: string;
  unitUsd: number;
  subtotalUsd: number;
  subtotalBs: number;
  availableStock: number;
  totalReserved: number;
  exceedsOwnStock: boolean;
  exceedsCombinedStock: boolean;
}

export function productHasModifiers(product: Product | undefined): boolean {
  if (!product) return false;
  return Boolean(
    (product.optionGroups && product.optionGroups.length > 0) ||
      (product.removableIngredients && product.removableIngredients.length > 0) ||
      (product.mixerChoices && product.mixerChoices.length > 0) ||
      (product.extras && product.extras.length > 0),
  );
}
