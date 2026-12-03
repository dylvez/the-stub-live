import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '@/contexts/AuthContext';
import { db, isFirebaseConfigured } from '@/services/firebase/config';
import type { StubRecord } from '@/types';
import { compareByShowDate } from './lib/dates';
import { MyStubsContext, type MyStubsContextValue } from './useMyStubs';

interface Loaded {
  uid: string;
  stubs: StubRecord[];
  error: string | null;
  fromCache: boolean;
}

const NO_STUBS: StubRecord[] = [];

/**
 * One live load of the signed-in user's stubs, shared by the archive, stats, profile and the
 * Make tools. Nothing is fetched until a screen calls `useMyStubs()`; after that the list
 * stays live until sign-out. Filtering, sorting and statistics happen in the browser.
 */
export function MyStubsProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const { user, loading: authLoading } = useAuth();
  const uid = user?.uid ?? null;
  const [active, setActive] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  const activate = useCallback(() => setActive(true), []);

  useEffect(() => {
    if (!active || !uid || !isFirebaseConfigured) return;
    const mine = query(collection(db, 'stubs'), where('userId', '==', uid));
    return onSnapshot(
      mine,
      (snapshot) => {
        const stubs = snapshot.docs
          .map((d) => ({ ...d.data(), id: d.id }) as StubRecord)
          .sort((a, b) => compareByShowDate(b, a));
        setLoaded({ uid, stubs, error: null, fromCache: snapshot.metadata.fromCache });
      },
      (err) => {
        console.error('Could not load your stubs:', err.code, err.message);
        setLoaded({ uid, stubs: NO_STUBS, error: 'Your stubs could not be loaded.', fromCache: false });
      },
    );
  }, [active, uid]);

  // A list loaded for someone else (the previous sign-in) is never shown.
  const current = loaded && loaded.uid === uid ? loaded : null;
  const waiting = authLoading || (!!uid && isFirebaseConfigured && !current);

  const value = useMemo<MyStubsContextValue>(() => ({
    stubs: current?.stubs ?? NO_STUBS,
    loading: waiting,
    error: current?.error ?? null,
    fromCache: current?.fromCache ?? false,
    activate,
  }), [current, waiting, activate]);

  return <MyStubsContext.Provider value={value}>{children}</MyStubsContext.Provider>;
}
