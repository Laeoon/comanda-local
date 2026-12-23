import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { useEffect, useRef, useState } from 'react';
import type {
  AppSettings,
  BossInboxItem,
  ClosedTab,
  InternalConsumption,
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
  subscribeAdminSecurity,
  subscribeCashFunds,
  subscribeCollection,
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
  wasteLogs: WasteLog[];
  internalConsumption: InternalConsumption[];
  bossInbox: BossInboxItem[];
  teamUsers: UserProfile[];
  teamEmailsByUid: Record<string, string>;
  ready: boolean;
}

export function useCloudSync() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loadedUid, setLoadedUid] = useState<string | null>(null);
  const profileLoading = Boolean(firebaseUser && loadedUid !== firebaseUser.uid);

  const [cloud, setCloud] = useState<CloudDataBundle>({
    settings: null,
    adminPin: '',
    products: [],
    stockItems: [],
    openTabs: [],
    closedTabs: [],
    cashFundsByDay: {},
    wasteLogs: [],
    internalConsumption: [],
    bossInbox: [],
    teamUsers: [],
    teamEmailsByUid: {},
    ready: false,
  });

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
        setCloud((prev) => ({ ...prev, ready: false, adminPin: '' }));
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
        unsubProfile = subscribeOwnProfile(targetUid, (next) => {
          if (active) setUserProfile(next);
        });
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
  }, [firebaseUser]);

  const isAuthorizedInCloud = Boolean(
    firebaseUser &&
      userProfile &&
      userProfile.status === 'approved' &&
      (userProfile.onShift || userProfile.isOwner || userProfile.isAdmin),
  );

  // 3. Subscribe to live business collections ONLY when authorized (aligned with firestore.rules)
  useEffect(() => {
    if (!isAuthorizedInCloud || !userProfile) return;

    const unsubs: Array<() => void> = [];
    const isBossOrAdmin = userProfile.isOwner || userProfile.isAdmin;
    const canReadClosedTabs =
      isBossOrAdmin ||
      userProfile.stations.mesero ||
      userProfile.stations.cajeroSoft ||
      userProfile.stations.cajeroFull;

    unsubs.push(
      subscribeSettings((settings) => {
        setCloud((prev) => ({ ...prev, settings, ready: true }));
      }),
    );
    unsubs.push(
      subscribeCollection<Product>('products', (products) => {
        setCloud((prev) => ({ ...prev, products }));
      }),
    );
    unsubs.push(
      subscribeCollection<StockItem>('stockItems', (stockItems) => {
        setCloud((prev) => ({ ...prev, stockItems }));
      }),
    );
    unsubs.push(
      subscribeCollection<OpenTab>('openTabs', (openTabs) => {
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
      }),
    );
    if (canReadClosedTabs) {
      unsubs.push(
        subscribeCollection<ClosedTab>('closedTabs', (closedTabs) => {
          setCloud((prev) => ({ ...prev, closedTabs }));
        }),
      );
    }
    if (isBossOrAdmin || userProfile.stations.cajeroFull) {
      unsubs.push(
        subscribeCashFunds((cashFundsByDay) => {
          setCloud((prev) => ({ ...prev, cashFundsByDay }));
        }),
      );
    }
    unsubs.push(
      subscribeCollection<WasteLog>('wasteLogs', (wasteLogs) => {
        setCloud((prev) => ({ ...prev, wasteLogs }));
      }),
    );
    unsubs.push(
      subscribeCollection<InternalConsumption>('internalConsumption', (internalConsumption) => {
        setCloud((prev) => ({ ...prev, internalConsumption }));
      }),
    );
    if (isBossOrAdmin) {
      unsubs.push(
        subscribeAdminSecurity((adminPin) => {
          setCloud((prev) => ({ ...prev, adminPin }));
        }),
      );
      unsubs.push(
        subscribeCollection<BossInboxItem>('bossInbox', (bossInbox) => {
          setCloud((prev) => ({ ...prev, bossInbox }));
        }),
      );
      unsubs.push(
        subscribeUsersTeam((teamUsers, teamEmailsByUid) => {
          setCloud((prev) => ({ ...prev, teamUsers, teamEmailsByUid }));
        }),
      );
    }

    return () => {
      for (const u of unsubs) u();
    };
  }, [isAuthorizedInCloud, userProfile]);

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
  };
}
