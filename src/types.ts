export const SCHEMA_VERSION = 2 as const;

export type NavTab = 'mesas' | 'comanda' | 'colas' | 'inventario' | 'caja' | 'ajustes';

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

export const PAGO_MOVIL_CHANNEL_IDS: ReadonlySet<PaymentChannelId> = new Set<PaymentChannelId>([
  'banesco_personal',
  'provincial_personal',
  'vzla_personal',
  'vzla_juridico',
  'bancamiga_juridico',
]);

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
  reference?: string;
  receiptId?: string;
}

export interface PaymentReceipt {
  id: string;
  dayKey: string;
  tabName: string;
  channelId: PaymentChannelId;
  channelLabel: string;
  amountBs: number;
  amountUsd: number;
  reference?: string;
  dataUrl: string;
  uploadedByUid: string;
  uploadedByName: string;
  createdAt: string;
}

export interface ShiftCashFund {
  usd: number;
  bs: number;
  closedAt?: string;
  closedByName?: string;
}

export type PrepStation = 'barra' | 'cocina' | 'otro';
export type StockArea = 'cocina' | 'botellas' | 'empaques';
export type PrepStatus = 'pending' | 'preparing' | 'ready' | 'delivered';
export type TabServiceType = 'local' | 'llevar' | 'delivery';

export interface RecipeComponent {
  stockId: string;
  area: StockArea | 'barra';
  nombre: string;
  qty: number;
}

export interface ProductExtra {
  id: string;
  label: string;
  priceUsd: number;
  stockId?: string;
  area?: StockArea | 'barra';
  qty?: number;
}

export interface MixerChoice {
  id: string;
  label: string;
  deductions: Array<{ productId: string; qty: number }>;
}

export interface ProductOptionChoice {
  id: string;
  label: string;
  stockId?: string;
  productId?: string;
  qtyPerUnit?: number;
  priceDeltaUsd?: number;
}

export interface ProductOptionGroup {
  id: string;
  label: string;
  requiredCount: number;
  allowRepeat?: boolean;
  choices: ProductOptionChoice[];
}

export interface SelectedProductOption {
  groupId: string;
  groupLabel: string;
  choiceId: string;
  label: string;
  qty: number;
  stockId?: string;
  productId?: string;
  qtyPerUnit?: number;
  priceDeltaUsd?: number;
}

export interface ToboRoundBeer {
  productId: string;
  label: string;
  qty: number;
}

export interface ToboRoundEntry {
  at: string;
  byName: string;
  beers: ToboRoundBeer[];
}

export interface PendingToboRecord {
  id: string;
  tabName: string;
  dayKey: string;
  totalUnits: number;
  deliveredUnits: number;
  allowedBeerIds: string[];
  rounds: ToboRoundEntry[];
  status: 'pending' | 'completed';
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  nombre: string;
  categoria: string;
  precioUsd: number;
  stock: number;
  stockMinimo: number;
  usageCount: number;
  /** Quick 1-tap ON/OFF availability (e.g., turn off Mojito when out of lime). Defaults to true. */
  available?: boolean;
  station?: PrepStation;
  isQuickBeer?: boolean;
  isService?: boolean;
  description?: string;
  /** Independent toggle for public QR menu (?menu=1). Defaults to true when omitted. */
  showInPublicMenu?: boolean;
  /** Optional display order inside its category in the public QR menu (lower first). */
  sortOrder?: number;
  optionGroups?: ProductOptionGroup[];
  isTobo?: boolean;
  toboUnits?: number;
  toboBeerIds?: string[];
  removableIngredients?: string[];
  extras?: ProductExtra[];
  mixerChoices?: MixerChoice[];
  recipe?: RecipeComponent[];
}

export type StockTrackingMode = 'counted' | 'toggle';

export interface StockProductLink {
  productId: string;
  qty: number;
}

export interface StockItem {
  id: string;
  area: StockArea;
  nombre: string;
  unidad: string;
  stock: number;
  stockMinimo: number;
  /** Quick ON/OFF availability (especially useful for bar bottles) */
  available: boolean;
  trackingMode?: StockTrackingMode;
  linkedProducts?: StockProductLink[];
  serviceOnly?: boolean;
  updatedAt: string;
}

export interface SelectedExtra {
  id: string;
  label: string;
  priceUsd: number;
  stockId?: string;
  area?: StockArea | 'barra';
  qty?: number;
}

export interface TabItem {
  lineId?: string;
  productId: string;
  nombre: string;
  precioUsd: number;
  cantidad: number;
  removed?: string[];
  extras?: SelectedExtra[];
  selectedOptions?: SelectedProductOption[];
  mixerLabel?: string;
  mixerDeductions?: Array<{ productId: string; qty: number }>;
  note?: string;
  station?: PrepStation;
  isQuickBeer?: boolean;
  isTobo?: boolean;
  toboTotal?: number;
  toboDelivered?: number;
  toboBeerIds?: string[];
  toboRounds?: ToboRoundEntry[];
  prepStatus?: PrepStatus;
  orderedAt?: string;
  stockDeducted?: boolean;
}

export type OrderKind = 'mesa' | 'detallado' | 'interno';

export interface OpenTab {
  id: string;
  nombre: string;
  kind?: OrderKind;
  serviceType?: TabServiceType;
  deliveryFeeUsd?: number;
  deliveryAddress?: string;
  createdByUid?: string;
  createdByName?: string;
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
  noteSummary?: string;
}

export type ClosedTabStatus = 'paid' | 'debt' | 'voided';

export const DEFAULT_VOID_DEBT_REASONS: readonly string[] = [
  'Cobrada por gerencia',
  'Acuerdo / Condonada',
  'Error de registro',
];

export interface ClosedTab {
  id: string;
  nombre: string;
  kind?: OrderKind;
  serviceType?: TabServiceType;
  deliveryFeeUsd?: number;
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
  voidReason?: string;
  voidNote?: string;
  voidedAt?: string;
  voidedByUid?: string;
  voidedByName?: string;
  closedByUid?: string;
  closedByName?: string;
  totalUsd: number;
  totalBs: number;
  items: ClosedTabItem[];
}

export type AuditLogAction =
  | 'void_debt'
  | 'cash_fund_edit'
  | 'channel_config_change'
  | 'settings_change';

export interface AuditLogEntry {
  id: string;
  action: AuditLogAction;
  dayKey: string;
  actorUid: string;
  actorName: string;
  targetId?: string;
  targetLabel?: string;
  reason?: string;
  note?: string;
  amountUsd?: number;
  amountBs?: number;
  createdAt: string;
}

export interface JuridicoCheck {
  id: string;
  tabId: string;
  dayKey: string;
  channelId: PaymentChannelId;
  checked: boolean;
  checkedAt: string;
  checkedByUid: string;
  checkedByName: string;
}

export const JURIDICO_CHANNEL_IDS: ReadonlySet<PaymentChannelId> = new Set([
  'vzla_juridico',
  'bancamiga_juridico',
]);

export interface WasteLog {
  id: string;
  dayKey: string;
  area: 'barra' | 'cocina' | 'empaques';
  source: 'cuenta' | 'interno';
  tabName?: string;
  itemName: string;
  quantity: number;
  unit: string;
  reason: string;
  note?: string;
  valueUsd: number;
  reportedByUid: string;
  reportedByName: string;
  createdAt: string;
}

export type InternalConsumptionCategory = 'jefe' | 'personal' | 'cortesia';

export interface InternalConsumption {
  id: string;
  dayKey: string;
  category: InternalConsumptionCategory;
  itemName: string;
  quantity: number;
  note?: string;
  valueUsd: number;
  recordedByUid: string;
  recordedByName: string;
  createdAt: string;
}

export type InboxArea = 'cocina' | 'barra' | 'salon' | 'caja' | 'empaques';
export type InboxStatus = 'open' | 'seen' | 'done';

export type StationAlertAction = 'cancelled' | 'waste';

export interface StationAlert {
  id: string;
  dayKey: string;
  station: 'cocina' | 'barra';
  action: StationAlertAction;
  tabId: string;
  tabName: string;
  itemName: string;
  quantity: number;
  reason: string;
  note?: string;
  byUid: string;
  byName: string;
  createdAt: string;
}

export interface BossInboxItem {
  id: string;
  dayKey: string;
  fromUid: string;
  fromName: string;
  fromArea: InboxArea;
  title: string;
  note?: string;
  urgency: 'normal' | 'urgente';
  status: InboxStatus;
  createdAt: string;
  updatedAt: string;
}

export type UserStatus = 'pending' | 'approved' | 'revoked';

export interface UserStations {
  mesero: boolean;
  bartender: boolean;
  cocinero: boolean;
  cajeroSoft: boolean;
  cajeroFull: boolean;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  status: UserStatus;
  onShift: boolean;
  isOwner: boolean;
  isAdmin: boolean;
  stations: UserStations;
  createdAt: string;
  updatedAt: string;
}

export interface UserPrivate {
  uid: string;
  email: string;
  updatedAt: string;
}

export type RolePreviewMode =
  | 'actual'
  | 'mesero'
  | 'mesero_soft'
  | 'bartender'
  | 'cocinero'
  | 'cajero';

export interface EffectivePermissions {
  isOwner: boolean;
  isAdmin: boolean;
  canMesero: boolean;
  canBartender: boolean;
  canCocinero: boolean;
  canCharge: boolean;
  canCajaFull: boolean;
  canManageTeam: boolean;
  canManageKitchenStock: boolean;
  canManageBarStock: boolean;
  canManageEmpaques: boolean;
  canToggleProducts: boolean;
  canViewBossInbox: boolean;
}

export function getEffectivePermissions(
  profile: UserProfile | null,
  previewMode: RolePreviewMode = 'actual',
  adminUnlocked = true,
): EffectivePermissions {
  if (!profile) {
    // Offline emergency local mode: full access on local device
    return {
      isOwner: true,
      isAdmin: true,
      canMesero: true,
      canBartender: true,
      canCocinero: true,
      canCharge: true,
      canCajaFull: true,
      canManageTeam: false,
      canManageKitchenStock: true,
      canManageBarStock: true,
      canManageEmpaques: true,
      canToggleProducts: true,
      canViewBossInbox: true,
    };
  }

  const canPreview = profile.isOwner || profile.isAdmin;
  const activePreview = canPreview ? previewMode : 'actual';

  if (activePreview === 'mesero') {
    return {
      isOwner: false,
      isAdmin: false,
      canMesero: true,
      canBartender: false,
      canCocinero: false,
      canCharge: false,
      canCajaFull: false,
      canManageTeam: false,
      canManageKitchenStock: false,
      canManageBarStock: false,
      canManageEmpaques: false,
      canToggleProducts: false,
      canViewBossInbox: false,
    };
  }

  if (activePreview === 'mesero_soft') {
    return {
      isOwner: false,
      isAdmin: false,
      canMesero: true,
      canBartender: false,
      canCocinero: false,
      canCharge: true,
      canCajaFull: false,
      canManageTeam: false,
      canManageKitchenStock: false,
      canManageBarStock: false,
      canManageEmpaques: false,
      canToggleProducts: false,
      canViewBossInbox: false,
    };
  }

  if (activePreview === 'bartender') {
    return {
      isOwner: false,
      isAdmin: false,
      canMesero: false,
      canBartender: true,
      canCocinero: false,
      canCharge: false,
      canCajaFull: false,
      canManageTeam: false,
      canManageKitchenStock: false,
      canManageBarStock: true,
      canManageEmpaques: true,
      canToggleProducts: true,
      canViewBossInbox: false,
    };
  }

  if (activePreview === 'cocinero') {
    return {
      isOwner: false,
      isAdmin: false,
      canMesero: false,
      canBartender: false,
      canCocinero: true,
      canCharge: false,
      canCajaFull: false,
      canManageTeam: false,
      canManageKitchenStock: true,
      canManageBarStock: false,
      canManageEmpaques: true,
      canToggleProducts: true,
      canViewBossInbox: false,
    };
  }

  if (activePreview === 'cajero') {
    return {
      isOwner: false,
      isAdmin: false,
      canMesero: true,
      canBartender: false,
      canCocinero: false,
      canCharge: true,
      canCajaFull: true,
      canManageTeam: false,
      canManageKitchenStock: false,
      canManageBarStock: false,
      canManageEmpaques: false,
      canToggleProducts: true,
      canViewBossInbox: false,
    };
  }

  const elevated = profile.isOwner || (profile.isAdmin && adminUnlocked);
  const s = profile.stations;

  return {
    isOwner: profile.isOwner,
    isAdmin: elevated,
    canMesero: elevated || s.mesero || s.cajeroFull,
    canBartender: elevated || s.bartender,
    canCocinero: elevated || s.cocinero,
    canCharge: elevated || s.cajeroSoft || s.cajeroFull,
    canCajaFull: elevated || s.cajeroFull,
    canManageTeam: elevated,
    canManageKitchenStock: elevated || s.cocinero,
    canManageBarStock: elevated || s.bartender,
    canManageEmpaques: elevated || s.cocinero || s.bartender,
    canToggleProducts: elevated || s.cajeroFull || s.cocinero || s.bartender,
    canViewBossInbox: elevated,
  };
}

export interface AppSettings {
  bcvRate: number;
  bcvUpdatedAt: string;
  businessName: string;
  theme: ThemeMode;
  paymentChannels: PaymentChannelConfig[];
  defaultCashFund: ShiftCashFund;
  shiftCutoffHour: number;
  adminPin?: string;
  defaultDeliveryFeeUsd?: number;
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

export const DEFAULT_USER_STATIONS: UserStations = {
  mesero: false,
  bartender: false,
  cocinero: false,
  cajeroSoft: false,
  cajeroFull: false,
};

export function isOperationalStaffOnShift(user: UserProfile): boolean {
  return !user.isOwner && !user.isAdmin && user.status === 'approved' && user.onShift;
}

export function countOperationalStaffOnShift(users: readonly UserProfile[]): number {
  let count = 0;
  for (const user of users) {
    if (isOperationalStaffOnShift(user)) {
      count += 1;
    }
  }
  return count;
}

export function isCajaCapableProfile(user: UserProfile): boolean {
  return user.status === 'approved' && (user.isOwner || user.isAdmin || user.stations.cajeroFull);
}

export function isPureWaiter(permissions: EffectivePermissions): boolean {
  return (
    permissions.canMesero &&
    !permissions.canCharge &&
    !permissions.canCajaFull &&
    !permissions.isAdmin &&
    !permissions.isOwner
  );
}

export function canWaiterAddProductAfterFirstRound(
  product: Pick<Product, 'isQuickBeer' | 'isTobo'>,
): boolean {
  return Boolean(product.isQuickBeer || product.isTobo);
}
