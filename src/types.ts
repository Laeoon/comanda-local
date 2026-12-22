export const SCHEMA_VERSION = 2 as const;

export type NavTab = 'mesas' | 'comanda' | 'inventario' | 'caja' | 'ajustes';

export type ThemeMode = 'caribe_dark' | 'caribe_light';

export type PaymentChannelId =
  | 'efectivo_usd'
  | 'efectivo_bs'
  | 'punto_banesco'
  | 'punto_bancamiga'
  | 'banesco_personal'
  | 'provincial_personal'
  | 'vzla_personal'
  | 'vzla_juridico'
  | 'bancamiga_juridico';

export type ChannelCurrency = 'USD' | 'BS';

export interface PaymentChannelConfig {
  id: PaymentChannelId;
  label: string;
  nativeCurrency: ChannelCurrency;
  enabled: boolean;
}

export interface PaymentAllocation {
  channelId: PaymentChannelId;
  amountUsd: number;
  amountBs: number;
  labelSnapshot?: string;
}

export interface ShiftCashFund {
  usd: number;
  bs: number;
}

export interface Product {
  id: string;
  nombre: string;
  categoria: string;
  precioUsd: number;
  stock: number;
  stockMinimo: number;
  usageCount: number;
}

export interface TabItem {
  productId: string;
  nombre: string;
  precioUsd: number;
  cantidad: number;
}

export type OrderKind = 'mesa' | 'detallado';

export interface OpenTab {
  id: string;
  nombre: string;
  kind?: OrderKind;
  createdAt: string;
  updatedAt: string;
  items: TabItem[];
  draftItems?: TabItem[];
  lastRoundItems?: TabItem[];
}

export interface ClosedTabItem {
  productId: string;
  nombre: string;
  cantidad: number;
  precioUnitarioUsd: number;
  subtotalUsd: number;
  subtotalBs: number;
}

export type ClosedTabStatus = 'paid' | 'debt';

export interface ClosedTab {
  id: string;
  nombre: string;
  kind?: OrderKind;
  closedAt: string;
  dayKey: string;
  bcvRateSnapshot: number;
  status: ClosedTabStatus;
  payments: PaymentAllocation[];
  tipUsd: number;
  tipBs: number;
  tipChannelId?: PaymentChannelId;
  debtNote?: string;
  settledAt?: string;
  totalUsd: number;
  totalBs: number;
  items: ClosedTabItem[];
}

export interface AppSettings {
  bcvRate: number;
  bcvUpdatedAt: string;
  businessName: string;
  theme: ThemeMode;
  paymentChannels: PaymentChannelConfig[];
  defaultCashFund: ShiftCashFund;
  shiftCutoffHour: number;
}

export interface AppState {
  schemaVersion: typeof SCHEMA_VERSION;
  updatedAt: string;
  settings: AppSettings;
  products: Product[];
  openTabs: OpenTab[];
  closedTabs: ClosedTab[];
  cashFundsByDay: Record<string, ShiftCashFund>;
  activeTabId: string | null;
}

export const CANONICAL_PAYMENT_CHANNELS: ReadonlyArray<PaymentChannelConfig> = [
  { id: 'efectivo_usd', label: 'Efectivo $', nativeCurrency: 'USD', enabled: true },
  { id: 'efectivo_bs', label: 'Efectivo Bs', nativeCurrency: 'BS', enabled: true },
  { id: 'punto_banesco', label: 'Punto BANESCO', nativeCurrency: 'BS', enabled: true },
  { id: 'punto_bancamiga', label: 'Punto Bancamiga', nativeCurrency: 'BS', enabled: true },
  { id: 'banesco_personal', label: 'Banesco Personal', nativeCurrency: 'BS', enabled: true },
  { id: 'provincial_personal', label: 'Provincial Personal', nativeCurrency: 'BS', enabled: true },
  { id: 'vzla_personal', label: 'Vzla Personal', nativeCurrency: 'BS', enabled: true },
  { id: 'vzla_juridico', label: 'Vzla Jurídico', nativeCurrency: 'BS', enabled: true },
  { id: 'bancamiga_juridico', label: 'Bancamiga Jurídico', nativeCurrency: 'BS', enabled: true },
];

export const DEFAULT_CASH_FUND: ShiftCashFund = {
  usd: 11,
  bs: 1100,
};

export const DEFAULT_SHIFT_CUTOFF_HOUR = 6;

export function createDefaultPaymentChannels(): PaymentChannelConfig[] {
  return CANONICAL_PAYMENT_CHANNELS.map((ch) => ({ ...ch }));
}

export const DEFAULT_CATEGORIES = [
  'Cervezas',
  'Tobos',
  'Tragos',
  'Cócteles',
  'Servicios',
  'Hamburguesas',
  'Snacks',
  'Sin Alcohol',
  'Café',
  'Postres',
  'Otros',
] as const;
