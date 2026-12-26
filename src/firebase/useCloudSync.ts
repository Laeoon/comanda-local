import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { useEffect, useRef, useState } from 'react';
import type {
  AppSettings,
  BossInboxItem,
  ClosedTab,
  InternalConsumption,
  JuridicoCheck,
  OpenTab,
  Product,
  ShiftCashFund,
  StockItem,
  UserProfile,
  WasteLog,
} from '../types.ts';
import { playSoftChime } from '../utils/sound.ts';
import { auth, googleProvider } from './config.ts';
import {
  ensureUserProfile,
  fetchAllClosedTabsDoc,
  subscribeAdminSecurity,
  subscribeCashFunds,
  subscribeClosedTabsBounded,
  subscribeCollection,
  subscribeCollectionOrdered,
  subscribeJuridicoChecks,
  subscribeOwnProfile,
  subscribeSettings,
  subscribeUsersTeam,
} from './db.ts';

export interface CloudDataBundle {
  settings: AppSettings | null;
  adminPin: string;
  products: Product[];
  stockItems: StockItem[];
  openTabs: OpenTab[];
  closedTabs: ClosedTab[];
  cashFundsByDay: Record<string, ShiftCashFund>;
  juridicoChecks: Record<string, JuridicoCheck>;
  wasteLogs: WasteLog[];
  internalConsumption: InternalConsumption[];
  bossInbox: BossInboxItem[];
  teamUsers: UserProfile[];
  teamEmailsByUid: Record<string, string>;
  ready: boolean;
}

const EMPTY_CLOUD_BUNDLE: CloudDataBundle = {
  settings: null,
  adminPin: '',
  products: [],
  stockItems: [],
  openTabs: [],
  closedTabs: [],
  cashFundsByDay: {},
  juridicoChecks: {},
  wasteLogs: [],
  internalConsumption: [],
  bossInbox: [],
  teamUsers: [],
  teamEmailsByUid: {},
  ready: false,
};

export function useCloudSync() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loadedUid, setLoadedUid] = useState<string | null>(null);
  const [profileRetryTick, setProfileRetryTick] = useState(0);
  const profileLoading = Boolean(firebaseUser && loadedUid !== firebaseUser.uid);

  const [cloud, setCloud] = useState<CloudDataBundle>(EMPTY_CLOUD_BUNDLE);

  const prevPendingCountRef = useRef<number | null>(null);
  const prevReadyCountRef = useRef<number | null>(null);

  // 1. Auth observer
  useEffect(() => {
    // Safety net: if the auth check never answers (slow storage on some phones), show the sign-in screen
    const safety = window.setTimeout(() => setAuthLoading(false), 8000);
    const unsub = onAuthStateChanged(auth, (user) => {
      window.clearTimeout(safety);
      setFirebaseUser(user);
      setAuthLoading(false);
      if (!user) {
        setUserProfile(null);
        setLoadedUid(null);
        prevPendingCountRef.current = null;
        prevReadyCountRef.current = null;
        setCloud(EMPTY_CLOUD_BUNDLE);
      }
    });
    return () => {
      window.clearTimeout(safety);
      unsub();
    };
  }, []);

  // 2. Ensure & subscribe to own user profile once signed in
  useEffect(() => {
    if (!firebaseUser) return;
    let active = true;
    let unsubProfile: (() => void) | null = null;
    const targetUid = firebaseUser.uid;

    ensureUserProfile(firebaseUser)
      .then((initialProfile) => {
        if (!active) return;
        setUserProfile(initialProfile);
        setLoadedUid(targetUid);
        setAuthError('');
        unsubProfile = subscribeOwnProfile(
          targetUid,
          (next) => {
            if (active) setUserProfile(next);
          },
          (err) => {
            console.warn('[Comanda Sync] profile:', err.message);
          },
        );
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadedUid(targetUid);
        setAuthError(
          err instanceof Error ? err.message : 'No se pudo verificar el perfil de usuario.',
        );
      });

    return () => {
      active = false;
      unsubProfile?.();
    };
  }, [firebaseUser, profileRetryTick]);

  const retryProfile = () => {
    setAuthError('');
    setLoadedUid(null);
    setProfileRetryTick((n) => n + 1);
  };

  const isAuthorizedInCloud = Boolean(
    firebaseUser &&
      userProfile &&
      userProfile.status === 'approved' &&
      (userProfile.onShift || userProfile.isOwner || userProfile.isAdmin),
  );

  const profileUid = userProfile?.uid ?? '';
  const isBossOrAdmin = Boolean(userProfile?.isOwner || userProfile?.isAdmin);
  const canReadClosedTabs = Boolean(
    isBossOrAdmin ||
      userProfile?.stations.mesero ||
      userProfile?.stations.cajeroSoft ||
      userProfile?.stations.cajeroFull,
  );
  const canReadCashFunds = Boolean(isBossOrAdmin || userProfile?.stations.cajeroFull);

  // 3. Subscribe to live business collections ONLY when authorized (aligned with firestore.rules)
  useEffect(() => {
    if (!isAuthorizedInCloud || !profileUid) return;

    const onSnapErr = (label: string) => (err: Error) => {
      console.warn(`[Comanda Sync] ${label}:`, err.message);
    };

    const unsubs: Array<() => void> = [];

    unsubs.push(
      subscribeSettings(
        (settings) => {
          setCloud((prev) => ({ ...prev, settings, ready: true }));
        },
        onSnapErr('settings'),
      ),
    );
    unsubs.push(
      subscribeCollection<Product>(
        'products',
        (products) => {
          setCloud((prev) => ({ ...prev, products }));
        },
        onSnapErr('products'),
      ),
    );
    unsubs.push(
      subscribeCollection<StockItem>(
        'stockItems',
        (stockItems) => {
          setCloud((prev) => ({ ...prev, stockItems }));
        },
        onSnapErr('stockItems'),
      ),
    );
    unsubs.push(
      subscribeCollection<OpenTab>(
        'openTabs',
        (openTabs) => {
          // Play soft chime when new pending or ready orders arrive in real time
          let pending = 0;
          let ready = 0;
          for (const t of openTabs) {
            for (const item of t.items) {
              if ((item.prepStatus ?? 'pending') === 'pending') pending += 1;
              if (item.prepStatus === 'ready') ready += 1;
            }
          }
          if (prevPendingCountRef.current !== null && pending > prevPendingCountRef.current) {
            playSoftChime('order');
          } else if (prevReadyCountRef.current !== null && ready > prevReadyCountRef.current) {
            playSoftChime('ready');
          }
          prevPendingCountRef.current = pending;
          prevReadyCountRef.current = ready;

          setCloud((prev) => ({ ...prev, openTabs }));
        },
        onSnapErr('openTabs'),
      ),
    );
    if (canReadClosedTabs) {
      unsubs.push(
        subscribeClosedTabsBounded(
          250,
          (closedTabs) => {
            setCloud((prev) => ({ ...prev, closedTabs }));
          },
          onSnapErr('closedTabs'),
        ),
      );
    }
    if (canReadCashFunds) {
      unsubs.push(
        subscribeCashFunds(
          (cashFundsByDay) => {
            setCloud((prev) => ({ ...prev, cashFundsByDay }));
          },
          onSnapErr('cashFunds'),
          60,
        ),
      );
      unsubs.push(
        subscribeJuridicoChecks(
          (juridicoChecks) => {
            setCloud((prev) => ({ ...prev, juridicoChecks }));
          },
          onSnapErr('juridicoChecks'),
          250,
        ),
      );
    }
    unsubs.push(
      subscribeCollectionOrdered<WasteLog>(
        'wasteLogs',
        'createdAt',
        150,
        (wasteLogs) => {
          setCloud((prev) => ({ ...prev, wasteLogs }));
        },
        onSnapErr('wasteLogs'),
      ),
    );
    unsubs.push(
      subscribeCollectionOrdered<InternalConsumption>(
        'internalConsumption',
        'createdAt',
        150,
        (internalConsumption) => {
          setCloud((prev) => ({ ...prev, internalConsumption }));
        },
        onSnapErr('internalConsumption'),
      ),
    );
    if (isBossOrAdmin) {
      unsubs.push(
        subscribeAdminSecurity(
          (adminPin) => {
            setCloud((prev) => ({ ...prev, adminPin }));
          },
          onSnapErr('adminSecurity'),
        ),
      );
      unsubs.push(
        subscribeCollectionOrdered<BossInboxItem>(
          'bossInbox',
          'createdAt',
          100,
          (bossInbox) => {
            setCloud((prev) => ({ ...prev, bossInbox }));
          },
          onSnapErr('bossInbox'),
        ),
      );
      unsubs.push(
        subscribeUsersTeam(
          (teamUsers, teamEmailsByUid) => {
            setCloud((prev) => ({ ...prev, teamUsers, teamEmailsByUid }));
          },
          onSnapErr('team'),
        ),
      );
    }

    return () => {
      for (const u of unsubs) u();
      setCloud(EMPTY_CLOUD_BUNDLE);
    };
  }, [isAuthorizedInCloud, profileUid, isBossOrAdmin, canReadClosedTabs, canReadCashFunds]);

  const handleSignInGoogle = async () => {
    setAuthBusy(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message.includes('popup-closed-by-user')
          ? 'Inicio de sesión cancelado.'
          : 'No se pudo iniciar sesión con Google. Intenta de nuevo.';
      setAuthError(msg);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const loadAllClosedTabs = async (): Promise<number> => {
    const all = await fetchAllClosedTabsDoc();
    setCloud((prev) => ({ ...prev, closedTabs: all }));
    return all.length;
  };

  return {
    firebaseUser,
    authLoading,
    authBusy,
    authError,
    userProfile,
    profileLoading,
    isAuthorizedInCloud,
    cloud,
    handleSignInGoogle,
    handleSignOut,
    retryProfile,
    loadAllClosedTabs,
  };
}
