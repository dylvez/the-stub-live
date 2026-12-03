import { useState, useEffect } from 'react';
import { doc, onSnapshot, type Timestamp } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '@/services/firebase/config';
import type { StubRecord } from '@/types';

export type { StubRecord };

export interface UseStubReturn {
  stub: StubRecord | null;
  isLoading: boolean;
  error: string | null;
}

function toDate(val: Timestamp | string | undefined): Date {
  if (!val) return new Date();
  if (typeof val === 'string') return new Date(val);
  if (typeof (val as Timestamp).toDate === 'function') return (val as Timestamp).toDate();
  return new Date();
}

export { toDate as stubToDate };

export function useStub(id: string | undefined): UseStubReturn {
  const [stub, setStub] = useState<StubRecord | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) {
      setIsLoading(false);
      return;
    }

    // Wait for auth to resolve before subscribing to Firestore
    // This prevents permission-denied errors when auth hasn't loaded yet
    let unsubFirestore: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, () => {
      // Auth state resolved (user or null) — now subscribe to Firestore
      if (unsubFirestore) unsubFirestore(); // clean up any prior listener

      unsubFirestore = onSnapshot(
        doc(db, 'stubs', id),
        (snapshot) => {
          if (snapshot.exists()) {
            setStub({ ...snapshot.data(), id: snapshot.id } as StubRecord);
            setError(null);
          } else {
            setError('Stub not found');
          }
          setIsLoading(false);
        },
        (err) => {
          console.error('useStub snapshot error:', err.code, err.message);
          if (err.code === 'permission-denied') {
            setError('This show is private, or it does not exist.');
          } else {
            setError(err.message);
          }
          setIsLoading(false);
        },
      );
    });

    return () => {
      unsubAuth();
      if (unsubFirestore) unsubFirestore();
    };
  }, [id]);

  return { stub, isLoading, error };
}
