import { formatBs, formatUsd } from './format.ts';

export type AmountVisibilityMode = 'hidden' | 'partial' | 'full';

export type AmountScope =
  | 'aggregate_revenue'
  | 'channel_breakdown'
  | 'operational_cash_fund'
  | 'operational_debt'
  | 'operational_tips'
  | 'juridico_pending'
  | 'juridico_checked'
  | 'ticket_detail';

const PARTIAL_VISIBLE_SCOPES: ReadonlySet<AmountScope> = new Set<AmountScope>([
  'operational_cash_fund',
  'operational_debt',
  'operational_tips',
  'juridico_pending',
  'ticket_detail',
]);

export function isScopeVisible(mode: AmountVisibilityMode, scope: AmountScope): boolean {
  if (mode === 'full') return true;
  if (mode === 'hidden') return false;
  return PARTIAL_VISIBLE_SCOPES.has(scope);
}

export function displayUsd(amount: number, visible: boolean): string {
  return visible ? formatUsd(amount) : '$**';
}

export function displayBs(amount: number, visible: boolean): string {
  return visible ? formatBs(amount) : '** Bs';
}
