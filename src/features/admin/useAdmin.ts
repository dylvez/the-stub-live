import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { getMyAdmin } from '@/services/firebase/admin';
import type { AdminRecord } from '@/types/admin';

export interface UseAdminReturn {
  /** The signed-in person's admin record, or null if they are not an admin. */
  admin: AdminRecord | null;
  /** True until it is known whether they are one. */
  loading: boolean;
}

/** Whether the signed-in person is an admin. Asked once per sign-in. */
export function useAdmin(): UseAdminReturn {
  const { user, loading: authLoading } = useAuth();
  const uid = user?.uid ?? null;
  // The answer, kept with the person it is about, so one person's answer is never used for another.
  const [answer, setAnswer] = useState<{ uid: string; admin: AdminRecord | null } | null>(null);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    void getMyAdmin(uid).then((admin) => { if (!cancelled) setAnswer({ uid, admin }); });
    return () => { cancelled = true; };
  }, [uid]);

  if (authLoading) return { admin: null, loading: true };
  if (!uid) return { admin: null, loading: false };
  const known = answer && answer.uid === uid ? answer : null;
  return { admin: known ? known.admin : null, loading: !known };
}
