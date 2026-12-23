import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { createDefaultMenuProducts } from '../data/menuCatalog.ts';
import type {
  AppSettings,
  BossInboxItem,
  ClosedTab,
  InboxStatus,
  InternalConsumption,
  JuridicoCheck,
  OpenTab,
  PaymentReceipt,
  Product,
  ShiftCashFund,
  StockItem,
  UserPrivate,
  UserProfile,
  WasteLog,
} from '../types.ts';
import {
  createDefaultPaymentChannels,
  DEFAULT_CASH_FUND,
  DEFAULT_SHIFT_CUTOFF_HOUR,
  DEFAULT_USER_STATIONS,
} from '../types.ts';
import { db, OWNER_EMAIL } from './config.ts';

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

export function isOwnerEmail(user: User): boolean {
  return Boolean(
    user.emailVerified && user.email && user.email.toLowerCase() === OWNER_EMAIL.toLowerCase(),
  );
}

/**
 * Ensures a signed-in user has a profile document.
 * - The single bootstrapped owner email auto-provisions as approved owner + seeds menu once.
 * - Every other new Google account is created as status='pending' with zero station privileges
 *   until approved by Owner/Admin.
 */
export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const now = new Date().toISOString();
  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users_private', user.uid);

  const existing = await getDoc(userRef);
  const owner = isOwnerEmail(user);
  const existingData = existing.exists() ? (existing.data() as UserProfile) : null;

  if (existingData && existingData.status === 'revoked' && !owner) {
    return existingData;
  }

  if (user.email && user.emailVerified) {
    await setDoc(
      privateRef,
      stripUndefined<UserPrivate>({
        uid: user.uid,
        email: user.email.toLowerCase(),
        updatedAt: now,
      }),
      { merge: true },
    );
  }

  if (existingData) {
    const data = existingData;
    if (owner && (!data.isOwner || data.status !== 'approved')) {
      const upgraded: UserProfile = {
        ...data,
        isOwner: true,
        isAdmin: true,
        status: 'approved',
        onShift: true,
        stations: {
          mesero: true,
          bartender: true,
          cocinero: true,
          cajeroSoft: true,
          cajeroFull: true,
        },
        updatedAt: now,
      };
      await setDoc(userRef, stripUndefined(upgraded));
      await seedBusinessIfEmpty();
      return upgraded;
    }
    if (owner) {
      await seedBusinessIfEmpty();
    }
    return data;
  }

  const freshProfile: UserProfile = owner
    ? {
        uid: user.uid,
        displayName: user.displayName || 'Jefe',
        photoURL: user.photoURL || undefined,
        status: 'approved',
        onShift: true,
        isOwner: true,
        isAdmin: true,
        stations: {
          mesero: true,
          bartender: true,
          cocinero: true,
          cajeroSoft: true,
          cajeroFull: true,
        },
        createdAt: now,
        updatedAt: now,
      }
    : {
        uid: user.uid,
        displayName: user.displayName || user.email?.split('@')[0] || 'Usuario',
        photoURL: user.photoURL || undefined,
        status: 'pending',
        onShift: false,
        isOwner: false,
        isAdmin: false,
        stations: { ...DEFAULT_USER_STATIONS },
        createdAt: now,
        updatedAt: now,
      };

  await setDoc(userRef, stripUndefined(freshProfile));

  if (owner) {
    await seedBusinessIfEmpty();
  }

  return freshProfile;
}

export async function seedBusinessIfEmpty(): Promise<void> {
  const settingsRef = doc(db, 'settings', 'business');
  const snap = await getDoc(settingsRef);
  if (snap.exists()) return;

  const now = new Date().toISOString();
  const initialSettings: AppSettings = {
    bcvRate: 52.4,
    bcvUpdatedAt: now,
    businessName: 'Comanda Local',
    theme: 'caribe_dark',
    paymentChannels: createDefaultPaymentChannels(),
    defaultCashFund: { ...DEFAULT_CASH_FUND },
    shiftCutoffHour: DEFAULT_SHIFT_CUTOFF_HOUR,
    defaultDeliveryFeeUsd: 2,
  };

  const batch = writeBatch(db);
  batch.set(settingsRef, stripUndefined(initialSettings));

  for (const product of createDefaultMenuProducts()) {
    batch.set(doc(db, 'products', product.id), stripUndefined(product));
  }

  const initialTabs: OpenTab[] = [
    {
      id: 'tab_mesa_1',
      nombre: 'Mesa 1',
      serviceType: 'local',
      createdAt: now,
      updatedAt: now,
      items: [],
    },
    {
      id: 'tab_barra',
      nombre: 'Barra',
      serviceType: 'local',
      createdAt: now,
      updatedAt: now,
      items: [],
    },
  ];
  for (const tab of initialTabs) {
    batch.set(doc(db, 'openTabs', tab.id), stripUndefined(tab));
  }

  await batch.commit();
}

export function subscribeOwnProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void,
  onError?: (err: Error) => void,
): () => void {
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (err) => onError?.(err),
  );
}

export function subscribeSettings(
  onData: (settings: AppSettings | null) => void,
  onError?: (err: Error) => void,
): () => void {
  return onSnapshot(
    doc(db, 'settings', 'business'),
    (snap) => {
      onData(snap.exists() ? (snap.data() as AppSettings) : null);
    },
    (err) => onError?.(err),
  );
}

export function subscribeAdminSecurity(
  onData: (adminPin: string) => void,
  onError?: (err: Error) => void,
): () => void {
  return onSnapshot(
    doc(db, 'settings', 'adminSecurity'),
    (snap) => {
      const data = snap.exists() ? (snap.data() as { adminPin?: string }) : null;
      onData(typeof data?.adminPin === 'string' ? data.adminPin : '');
    },
    (err) => onError?.(err),
  );
}

export function subscribeCollection<T>(
  collectionName: string,
  onData: (items: T[]) => void,
  onError?: (err: Error) => void,
): () => void {
  return onSnapshot(
    collection(db, collectionName),
    (snap) => {
      const items = snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
      onData(items);
    },
    (err) => onError?.(err),
  );
}

export function subscribeCashFunds(
  onData: (funds: Record<string, ShiftCashFund>) => void,
  onError?: (err: Error) => void,
): () => void {
  return onSnapshot(
    collection(db, 'cashFunds'),
    (snap) => {
      const out: Record<string, ShiftCashFund> = {};
      for (const d of snap.docs) {
        out[d.id] = d.data() as ShiftCashFund;
      }
      onData(out);
    },
    (err) => onError?.(err),
  );
}

export function subscribeJuridicoChecks(
  onData: (checks: Record<string, JuridicoCheck>) => void,
  onError?: (err: Error) => void,
): () => void {
  return onSnapshot(
    collection(db, 'juridicoChecks'),
    (snap) => {
      const out: Record<string, JuridicoCheck> = {};
      for (const d of snap.docs) {
        out[d.id] = { ...(d.data() as JuridicoCheck), id: d.id };
      }
      onData(out);
    },
    (err) => onError?.(err),
  );
}

export function subscribeUsersTeam(
  onData: (users: UserProfile[], emailsByUid: Record<string, string>) => void,
  onError?: (err: Error) => void,
): () => void {
  let latestUsers: UserProfile[] = [];
  let latestEmails: Record<string, string> = {};

  const unsubUsers = onSnapshot(
    collection(db, 'users'),
    (snap) => {
      latestUsers = snap.docs.map((d) => d.data() as UserProfile);
      onData(latestUsers, latestEmails);
    },
    (err) => onError?.(err),
  );

  const unsubPriv = onSnapshot(
    collection(db, 'users_private'),
    (snap) => {
      const map: Record<string, string> = {};
      for (const d of snap.docs) {
        const data = d.data() as UserPrivate;
        map[d.id] = data.email;
      }
      latestEmails = map;
      onData(latestUsers, latestEmails);
    },
    (err) => onError?.(err),
  );

  return () => {
    unsubUsers();
    unsubPriv();
  };
}

// --- Writers ---

export async function saveSettingsDoc(settings: AppSettings): Promise<void> {
  const { adminPin: _omitted, ...publicBusinessSettings } = settings;
  void _omitted;
  await setDoc(doc(db, 'settings', 'business'), stripUndefined(publicBusinessSettings));
}

export async function saveAdminSecurityDoc(adminPin: string): Promise<void> {
  await setDoc(
    doc(db, 'settings', 'adminSecurity'),
    stripUndefined({
      adminPin,
      updatedAt: new Date().toISOString(),
    }),
  );
}

export async function upsertProductDoc(product: Product): Promise<void> {
  await setDoc(doc(db, 'products', product.id), stripUndefined(product));
}

export async function setProductAvailabilityDoc(
  productId: string,
  available: boolean,
): Promise<void> {
  await updateDoc(doc(db, 'products', productId), { available });
}

export async function setProductsAvailabilityBatch(
  productIds: string[],
  available: boolean,
): Promise<void> {
  const uniqueIds = Array.from(new Set(productIds));
  for (let i = 0; i < uniqueIds.length; i += 400) {
    const batch = writeBatch(db);
    for (const id of uniqueIds.slice(i, i + 400)) {
      batch.update(doc(db, 'products', id), { available });
    }
    await batch.commit();
  }
}

export async function incrementProductUsageDoc(
  productId: string,
  delta: number,
): Promise<void> {
  if (!Number.isFinite(delta) || delta <= 0) return;
  const safeDelta = Math.min(100, Math.floor(delta));
  if (safeDelta <= 0) return;
  await updateDoc(doc(db, 'products', productId), { usageCount: increment(safeDelta) });
}

export async function updateProductStockDoc(
  productId: string,
  stock: number,
  usageDelta?: number,
): Promise<void> {
  const payload: Record<string, unknown> = {
    stock: Math.max(0, Math.floor(stock)),
  };
  if (usageDelta !== undefined && Number.isFinite(usageDelta) && usageDelta > 0) {
    const safeDelta = Math.min(100, Math.floor(usageDelta));
    if (safeDelta > 0) {
      payload.usageCount = increment(safeDelta);
    }
  }
  await updateDoc(doc(db, 'products', productId), payload);
}

export async function updateBcvRateDoc(bcvRate: number, bcvUpdatedAt: string): Promise<void> {
  await updateDoc(doc(db, 'settings', 'business'), { bcvRate, bcvUpdatedAt });
}

export async function replaceAllMenuProducts(products: Product[]): Promise<void> {
  const existing = await getDocs(collection(db, 'products'));
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  for (const d of existing.docs) {
    ops.push((batch) => batch.delete(d.ref));
  }
  for (const p of products) {
    ops.push((batch) => batch.set(doc(db, 'products', p.id), stripUndefined(p)));
  }
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 400)) op(batch);
    await batch.commit();
  }
}

export async function deleteProductDoc(productId: string): Promise<void> {
  await deleteDoc(doc(db, 'products', productId));
}

export async function upsertStockItemDoc(item: StockItem): Promise<void> {
  await setDoc(doc(db, 'stockItems', item.id), stripUndefined(item));
}

export async function deleteStockItemDoc(itemId: string): Promise<void> {
  await deleteDoc(doc(db, 'stockItems', itemId));
}

export async function upsertOpenTabDoc(tab: OpenTab): Promise<void> {
  await setDoc(doc(db, 'openTabs', tab.id), stripUndefined(tab));
}

export async function updateOpenTabItemsDoc(
  tabId: string,
  items: OpenTab['items'],
  updatedAt: string,
): Promise<void> {
  await updateDoc(doc(db, 'openTabs', tabId), {
    items: stripUndefined(items),
    updatedAt,
  });
}

export async function deleteOpenTabDoc(tabId: string): Promise<void> {
  await deleteDoc(doc(db, 'openTabs', tabId));
}

export async function saveClosedTabDoc(tab: ClosedTab): Promise<void> {
  await setDoc(doc(db, 'closedTabs', tab.id), stripUndefined(tab));
}

export async function settleClosedTabDebtDoc(
  tabId: string,
  patch: {
    payments: ClosedTab['payments'];
    tipUsd: number;
    tipBs: number;
    tipChannelId?: ClosedTab['tipChannelId'];
    settledAt: string;
  },
): Promise<void> {
  await updateDoc(
    doc(db, 'closedTabs', tabId),
    stripUndefined({
      status: 'paid',
      payments: patch.payments,
      tipUsd: patch.tipUsd,
      tipBs: patch.tipBs,
      ...(patch.tipChannelId ? { tipChannelId: patch.tipChannelId } : {}),
      settledAt: patch.settledAt,
    }),
  );
}

export async function deleteClosedTabDoc(tabId: string): Promise<void> {
  await deleteDoc(doc(db, 'closedTabs', tabId));
}

export async function clearClosedTabsByDay(dayKey?: string): Promise<void> {
  const snap = await getDocs(collection(db, 'closedTabs'));
  const targets = snap.docs.filter((d) => {
    const data = d.data() as ClosedTab;
    return !dayKey || data.dayKey === dayKey;
  });
  for (let i = 0; i < targets.length; i += 400) {
    const batch = writeBatch(db);
    for (const d of targets.slice(i, i + 400)) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
}

export async function savePaymentReceiptDoc(receipt: PaymentReceipt): Promise<void> {
  await setDoc(doc(db, 'paymentReceipts', receipt.id), stripUndefined(receipt));
}

export async function fetchPaymentReceiptDoc(receiptId: string): Promise<PaymentReceipt | null> {
  const snap = await getDoc(doc(db, 'paymentReceipts', receiptId));
  return snap.exists() ? (snap.data() as PaymentReceipt) : null;
}

export async function saveCashFundDoc(dayKey: string, fund: ShiftCashFund): Promise<void> {
  await setDoc(doc(db, 'cashFunds', dayKey), stripUndefined(fund));
}

export async function saveJuridicoCheckDoc(record: JuridicoCheck): Promise<void> {
  await setDoc(doc(db, 'juridicoChecks', record.id), stripUndefined(record));
}

export async function saveWasteLogDoc(log: WasteLog): Promise<void> {
  await setDoc(doc(db, 'wasteLogs', log.id), stripUndefined(log));
}

export async function saveInternalConsumptionDoc(record: InternalConsumption): Promise<void> {
  await setDoc(doc(db, 'internalConsumption', record.id), stripUndefined(record));
}

export async function saveBossInboxItemDoc(item: BossInboxItem): Promise<void> {
  await setDoc(doc(db, 'bossInbox', item.id), stripUndefined(item));
}

export async function updateBossInboxStatusDoc(
  item: BossInboxItem,
  status: InboxStatus,
): Promise<void> {
  await updateDoc(doc(db, 'bossInbox', item.id), {
    status,
    updatedAt: new Date().toISOString(),
  });
}

export async function closeOpenTabAtomicDoc(
  closedRecord: ClosedTab,
  openTabId: string,
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'closedTabs', closedRecord.id), stripUndefined(closedRecord));
  batch.delete(doc(db, 'openTabs', openTabId));
  await batch.commit();
}

export async function updateUserProfileDoc(profile: UserProfile): Promise<void> {
  await updateDoc(
    doc(db, 'users', profile.uid),
    stripUndefined({
      status: profile.status,
      onShift: profile.onShift,
      ...(profile.isAdmin !== undefined ? { isAdmin: profile.isAdmin } : {}),
      stations: profile.stations,
      updatedAt: new Date().toISOString(),
    }),
  );
}

export async function setOperationalStaffOffShift(users: UserProfile[]): Promise<number> {
  const now = new Date().toISOString();
  const targets = users.filter((u) => !u.isOwner && !u.isAdmin && u.status === 'approved' && u.onShift);
  for (let i = 0; i < targets.length; i += 400) {
    const batch = writeBatch(db);
    for (const u of targets.slice(i, i + 400)) {
      batch.update(doc(db, 'users', u.uid), { onShift: false, updatedAt: now });
    }
    await batch.commit();
  }
  return targets.length;
}
