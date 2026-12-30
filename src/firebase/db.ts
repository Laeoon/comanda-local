import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { createDefaultMenuProducts } from '../data/menuCatalog.ts';
import type { PublicMenuDocument } from '../data/publicMenu.ts';
import type {
  AppSettings,
  AuditLogEntry,
  BossInboxItem,
  ClosedTab,
  InboxStatus,
  InternalConsumption,
  JuridicoCheck,
  OpenTab,
  PaymentReceipt,
  PendingToboRecord,
  Product,
  ProductOptionGroup,
  ShiftCashFund,
  StationAlert,
  StockItem,
  TabItem,
  UserPrivate,
  UserProfile,
  WasteLog,
} from '../types.ts';
import {
  createDefaultPaymentChannels,
  DEFAULT_CASH_FUND,
  DEFAULT_SHIFT_CUTOFF_HOUR,
  DEFAULT_USER_STATIONS,
  isOperationalStaffOnShift,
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

export function subscribeCollectionOrdered<T>(
  collectionName: string,
  orderField: string,
  maxDocs: number,
  onData: (items: T[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const q = query(collection(db, collectionName), orderBy(orderField, 'desc'), limit(maxDocs));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
      onData(items);
    },
    (err) => onError?.(err),
  );
}

/**
 * Merges two single-field listeners (zero composite index required):
 * 1) All unpaid debts regardless of age
 * 2) The most recent `recentLimit` closed tabs
 */
export function subscribeClosedTabsBounded(
  recentLimit: number,
  onData: (items: ClosedTab[]) => void,
  onError?: (err: Error) => void,
): () => void {
  let debtMap = new Map<string, ClosedTab>();
  let recentMap = new Map<string, ClosedTab>();

  const emitMerged = () => {
    const merged = new Map<string, ClosedTab>(recentMap);
    for (const [id, tab] of debtMap.entries()) {
      merged.set(id, tab);
    }
    const list = Array.from(merged.values()).sort(
      (a, b) => new Date(b.closedAt).getTime() - new Date(a.closedAt).getTime(),
    );
    onData(list);
  };

  const unsubDebts = onSnapshot(
    query(collection(db, 'closedTabs'), where('status', '==', 'debt')),
    (snap) => {
      const next = new Map<string, ClosedTab>();
      for (const d of snap.docs) {
        next.set(d.id, { ...(d.data() as ClosedTab), id: d.id });
      }
      debtMap = next;
      emitMerged();
    },
    (err) => onError?.(err),
  );

  const unsubRecent = onSnapshot(
    query(collection(db, 'closedTabs'), orderBy('closedAt', 'desc'), limit(recentLimit)),
    (snap) => {
      const next = new Map<string, ClosedTab>();
      for (const d of snap.docs) {
        next.set(d.id, { ...(d.data() as ClosedTab), id: d.id });
      }
      recentMap = next;
      emitMerged();
    },
    (err) => onError?.(err),
  );

  return () => {
    unsubDebts();
    unsubRecent();
  };
}

export async function fetchAllClosedTabsDoc(): Promise<ClosedTab[]> {
  const snap = await getDocs(query(collection(db, 'closedTabs'), orderBy('closedAt', 'desc')));
  return snap.docs.map((d) => ({ ...(d.data() as ClosedTab), id: d.id }));
}

export function subscribeCashFunds(
  onData: (funds: Record<string, ShiftCashFund>) => void,
  onError?: (err: Error) => void,
  maxDocs = 60,
): () => void {
  const q = query(collection(db, 'cashFunds'), orderBy(documentId(), 'desc'), limit(maxDocs));
  return onSnapshot(
    q,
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
  maxDocs = 250,
): () => void {
  const q = query(collection(db, 'juridicoChecks'), orderBy('checkedAt', 'desc'), limit(maxDocs));
  return onSnapshot(
    q,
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

/**
 * Atomically decrements stock (clamped at >= 0) and optionally increments usageCount
 * inside a Firestore transaction so concurrent checkouts never overwrite each other.
 */
export async function decrementProductsStockTx(
  items: ReadonlyArray<{ productId: string; sold: number; usageDelta?: number }>,
): Promise<void> {
  const targets = items.filter((item) => Number.isFinite(item.sold) && item.sold > 0);
  if (targets.length === 0) return;

  await runTransaction(db, async (tx) => {
    const snapshots = await Promise.all(
      targets.map((item) => tx.get(doc(db, 'products', item.productId))),
    );
    targets.forEach((item, idx) => {
      const snap = snapshots[idx];
      if (!snap.exists()) return;
      const data = snap.data() as Product;
      const currentStock = Number.isFinite(data.stock) ? data.stock : 0;
      const currentUsage = Number.isFinite(data.usageCount) ? Math.floor(data.usageCount) : 0;
      const nextStock = Math.max(0, Math.floor(currentStock - Math.min(500, item.sold)));
      const hasUsageDelta =
        item.usageDelta !== undefined &&
        Number.isFinite(item.usageDelta) &&
        Math.min(100, Math.floor(item.usageDelta)) > 0;
      if (nextStock === currentStock && !hasUsageDelta) return;
      const payload: Record<string, unknown> = { stock: nextStock };
      if (hasUsageDelta) {
        const safeDelta = Math.min(100, Math.floor(item.usageDelta!));
        payload.usageCount = currentUsage + safeDelta;
      }
      tx.update(snap.ref, payload);
    });
  });
}

export async function adjustProductsStockTx(
  items: ReadonlyArray<{ productId: string; delta: number; usageIncrement?: number }>,
): Promise<void> {
  const targets = items.filter(
    (item) =>
      (Number.isFinite(item.delta) && item.delta !== 0) ||
      (item.usageIncrement !== undefined &&
        Number.isFinite(item.usageIncrement) &&
        Math.floor(item.usageIncrement) > 0),
  );
  if (targets.length === 0) return;

  await runTransaction(db, async (tx) => {
    const snapshots = await Promise.all(
      targets.map((item) => tx.get(doc(db, 'products', item.productId))),
    );
    targets.forEach((item, idx) => {
      const snap = snapshots[idx];
      if (!snap.exists()) return;
      const data = snap.data() as Product;
      const currentStock = Number.isFinite(data.stock) ? data.stock : 0;
      const clampedDelta = Math.max(-500, Math.min(500, item.delta));
      const nextStock = Math.max(0, Math.round((currentStock + clampedDelta) * 100) / 100);
      const currentUsage = Number.isFinite(data.usageCount) ? Math.floor(data.usageCount) : 0;
      const usageDelta =
        item.usageIncrement !== undefined && Number.isFinite(item.usageIncrement)
          ? Math.min(100, Math.max(0, Math.floor(item.usageIncrement)))
          : 0;
      const payload: Record<string, unknown> = {};
      if (nextStock !== currentStock) {
        payload.stock = nextStock;
      }
      if (usageDelta > 0) {
        payload.usageCount = currentUsage + usageDelta;
      }
      if (Object.keys(payload).length > 0) {
        tx.update(snap.ref, payload);
      }
    });
  });
}

export async function adjustStockItemsTx(
  items: ReadonlyArray<{ stockItemId: string; delta: number }>,
): Promise<void> {
  const targets = items.filter((item) => Number.isFinite(item.delta) && item.delta !== 0);
  if (targets.length === 0) return;
  const now = new Date().toISOString();

  await runTransaction(db, async (tx) => {
    const snapshots = await Promise.all(
      targets.map((item) => tx.get(doc(db, 'stockItems', item.stockItemId))),
    );
    targets.forEach((item, idx) => {
      const snap = snapshots[idx];
      if (!snap.exists()) return;
      const data = snap.data() as StockItem;
      const currentStock = Number.isFinite(data.stock) ? data.stock : 0;
      const clampedDelta = Math.max(-500, Math.min(500, item.delta));
      const nextStock = Math.max(0, Math.round((currentStock + clampedDelta) * 100) / 100);
      if (nextStock !== currentStock) {
        tx.update(snap.ref, { stock: nextStock, updatedAt: now });
      }
    });
  });
}

/**
 * Atomically applies a relative stock delta (+1 / -1 / etc.) clamped at >= 0.
 */
export async function adjustProductStockTx(productId: string, delta: number): Promise<void> {
  if (!Number.isFinite(delta) || delta === 0) return;
  const ref = doc(db, 'products', productId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const data = snap.data() as Product;
    const currentStock = Number.isFinite(data.stock) ? data.stock : 0;
    const nextStock = Math.max(0, Math.floor(currentStock + delta));
    tx.update(ref, { stock: nextStock });
  });
}

export async function replaceCollectionDocs<T extends { id: string }>(
  collectionName: string,
  docs: ReadonlyArray<T>,
): Promise<void> {
  const existing = await getDocs(collection(db, collectionName));
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  for (const d of existing.docs) {
    ops.push((batch) => batch.delete(d.ref));
  }
  for (const item of docs) {
    ops.push((batch) => batch.set(doc(db, collectionName, item.id), stripUndefined(item)));
  }
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 400)) op(batch);
    await batch.commit();
  }
}

export async function replaceCashFundsDocs(
  fundsByDay: Record<string, ShiftCashFund>,
): Promise<void> {
  const existing = await getDocs(collection(db, 'cashFunds'));
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  for (const d of existing.docs) {
    ops.push((batch) => batch.delete(d.ref));
  }
  for (const [dayKey, fund] of Object.entries(fundsByDay)) {
    ops.push((batch) => batch.set(doc(db, 'cashFunds', dayKey), stripUndefined(fund)));
  }
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 400)) op(batch);
    await batch.commit();
  }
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

/**
 * Atomically mutates only `items` and `updatedAt` inside a Firestore transaction
 * so Caja, Cocina, and Barra never overwrite each other or leave ghost items stuck.
 */
export async function mutateOpenTabItemsTx(
  tabId: string,
  mutator: (currentItems: TabItem[]) => TabItem[] | null,
  updatedAt: string,
): Promise<{ ok: boolean; items: TabItem[] }> {
  const ref = doc(db, 'openTabs', tabId);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return { ok: false, items: [] };
    const data = snap.data() as OpenTab;
    const currentItems = Array.isArray(data.items) ? data.items : [];
    const nextItems = mutator(currentItems);
    if (nextItems === null) {
      return { ok: false, items: currentItems };
    }
    tx.update(ref, {
      items: stripUndefined(nextItems),
      updatedAt,
    });
    return { ok: true, items: nextItems };
  });
}

export async function saveStationAlertDoc(alert: StationAlert): Promise<void> {
  await setDoc(doc(db, 'stationAlerts', alert.id), stripUndefined(alert));
}

export async function applyCatalogAndStockUpgradeBatch(
  productsToUpsert: readonly Product[],
  stockItemsToCreate: readonly StockItem[],
): Promise<void> {
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  for (const p of productsToUpsert) {
    ops.push((batch) => batch.set(doc(db, 'products', p.id), stripUndefined(p)));
  }
  for (const s of stockItemsToCreate) {
    ops.push((batch) => batch.set(doc(db, 'stockItems', s.id), stripUndefined(s)));
  }
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 400)) op(batch);
    await batch.commit();
  }
}

export async function deleteOpenTabDoc(tabId: string): Promise<void> {
  await deleteDoc(doc(db, 'openTabs', tabId));
}

export async function saveClosedTabDoc(
  tab: ClosedTab,
  receipts: ReadonlyArray<PaymentReceipt> = [],
): Promise<void> {
  if (receipts.length === 0) {
    await setDoc(doc(db, 'closedTabs', tab.id), stripUndefined(tab));
    return;
  }
  const batch = writeBatch(db);
  for (const receipt of receipts) {
    batch.set(doc(db, 'paymentReceipts', receipt.id), stripUndefined(receipt));
  }
  batch.set(doc(db, 'closedTabs', tab.id), stripUndefined(tab));
  await batch.commit();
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
  receipts: ReadonlyArray<PaymentReceipt> = [],
): Promise<void> {
  const updatePayload = stripUndefined({
    status: 'paid',
    payments: patch.payments,
    tipUsd: patch.tipUsd,
    tipBs: patch.tipBs,
    ...(patch.tipChannelId ? { tipChannelId: patch.tipChannelId } : {}),
    settledAt: patch.settledAt,
  });
  if (receipts.length === 0) {
    await updateDoc(doc(db, 'closedTabs', tabId), updatePayload);
    return;
  }
  const batch = writeBatch(db);
  for (const receipt of receipts) {
    batch.set(doc(db, 'paymentReceipts', receipt.id), stripUndefined(receipt));
  }
  batch.update(doc(db, 'closedTabs', tabId), updatePayload);
  await batch.commit();
}

export async function voidClosedTabDebtDoc(
  tabId: string,
  patch: {
    voidReason: string;
    voidNote?: string;
    voidedAt: string;
    voidedByUid: string;
    voidedByName: string;
  },
  auditEntry: AuditLogEntry,
): Promise<void> {
  const updatePayload = stripUndefined({
    status: 'voided',
    voidReason: patch.voidReason,
    ...(patch.voidNote ? { voidNote: patch.voidNote } : {}),
    voidedAt: patch.voidedAt,
    voidedByUid: patch.voidedByUid,
    voidedByName: patch.voidedByName,
  });
  const batch = writeBatch(db);
  batch.update(doc(db, 'closedTabs', tabId), updatePayload);
  batch.set(doc(db, 'auditLogs', auditEntry.id), stripUndefined(auditEntry));
  await batch.commit();
}

export async function appendAuditLogDoc(entry: AuditLogEntry): Promise<void> {
  await setDoc(doc(db, 'auditLogs', entry.id), stripUndefined(entry));
}

export async function deleteClosedTabDoc(tabId: string): Promise<void> {
  await deleteDoc(doc(db, 'closedTabs', tabId));
}

export async function clearClosedTabsByDay(dayKey?: string): Promise<void> {
  const tabsSnap = dayKey
    ? await getDocs(query(collection(db, 'closedTabs'), where('dayKey', '==', dayKey)))
    : await getDocs(collection(db, 'closedTabs'));
  const checksSnap = dayKey
    ? await getDocs(query(collection(db, 'juridicoChecks'), where('dayKey', '==', dayKey)))
    : await getDocs(collection(db, 'juridicoChecks'));
  const refs = [...tabsSnap.docs.map((d) => d.ref), ...checksSnap.docs.map((d) => d.ref)];
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db);
    for (const ref of refs.slice(i, i + 400)) {
      batch.delete(ref);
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
  receipts: ReadonlyArray<PaymentReceipt> = [],
): Promise<void> {
  const batch = writeBatch(db);
  for (const receipt of receipts) {
    batch.set(doc(db, 'paymentReceipts', receipt.id), stripUndefined(receipt));
  }
  batch.set(doc(db, 'closedTabs', closedRecord.id), stripUndefined(closedRecord));
  batch.delete(doc(db, 'openTabs', openTabId));
  await batch.commit();
}

export async function partialPayOpenTabAtomicDoc(
  closedRecord: ClosedTab,
  updatedOpenTab: OpenTab,
  receipts: ReadonlyArray<PaymentReceipt> = [],
): Promise<void> {
  const batch = writeBatch(db);
  for (const receipt of receipts) {
    batch.set(doc(db, 'paymentReceipts', receipt.id), stripUndefined(receipt));
  }
  batch.set(doc(db, 'closedTabs', closedRecord.id), stripUndefined(closedRecord));
  batch.set(doc(db, 'openTabs', updatedOpenTab.id), stripUndefined(updatedOpenTab));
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
  const targets = users.filter(isOperationalStaffOnShift);
  for (let i = 0; i < targets.length; i += 400) {
    const batch = writeBatch(db);
    for (const u of targets.slice(i, i + 400)) {
      batch.update(doc(db, 'users', u.uid), { onShift: false, updatedAt: now });
    }
    await batch.commit();
  }
  return targets.length;
}

export async function savePendingToboDoc(record: PendingToboRecord): Promise<void> {
  await setDoc(doc(db, 'pendingTobos', record.id), stripUndefined(record));
}

export async function updateProductOptionGroupsDoc(
  productId: string,
  optionGroups: ProductOptionGroup[],
): Promise<void> {
  await updateDoc(doc(db, 'products', productId), {
    optionGroups: stripUndefined(optionGroups),
  });
}

export async function deletePendingToboDoc(toboId: string): Promise<void> {
  await deleteDoc(doc(db, 'pendingTobos', toboId));
}

export interface PublicMenuProductPatch {
  id: string;
  showInPublicMenu?: boolean;
  sortOrder?: number;
  description?: string;
}

export async function updateProductsPublicMenuBatch(
  patches: PublicMenuProductPatch[],
): Promise<void> {
  if (patches.length === 0) return;
  for (let i = 0; i < patches.length; i += 400) {
    const batch = writeBatch(db);
    for (const patch of patches.slice(i, i + 400)) {
      const payload: Record<string, unknown> = {};
      if (typeof patch.showInPublicMenu === 'boolean') {
        payload.showInPublicMenu = patch.showInPublicMenu;
      }
      if (typeof patch.sortOrder === 'number' && Number.isFinite(patch.sortOrder)) {
        payload.sortOrder = Math.max(0, Math.min(9999, Math.floor(patch.sortOrder)));
      }
      if (typeof patch.description === 'string') {
        payload.description = patch.description.trim().slice(0, 200);
      }
      if (Object.keys(payload).length > 0) {
        batch.update(doc(db, 'products', patch.id), payload);
      }
    }
    await batch.commit();
  }
}

export async function savePublicMenuDoc(menu: PublicMenuDocument): Promise<void> {
  await setDoc(doc(db, 'publicMenu', 'current'), stripUndefined(menu));
}

export async function fetchPublicMenuDoc(): Promise<PublicMenuDocument | null> {
  const snap = await getDoc(doc(db, 'publicMenu', 'current'));
  return snap.exists() ? (snap.data() as PublicMenuDocument) : null;
}
