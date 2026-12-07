import { useEffect, useState } from 'react';
import { loadListingFixes, onListingFixesChanged, type ListingFix } from '@/services/api/listingFixes';

const EMPTY: ReadonlyMap<string, ListingFix> = new Map();

/** The listing fixes in force, loaded once and shared; updated when an admin changes one. */
export function useListingFixes(): ReadonlyMap<string, ListingFix> {
  const [fixes, setFixes] = useState<ReadonlyMap<string, ListingFix>>(EMPTY);
  const [turn, setTurn] = useState(0);
  useEffect(() => onListingFixesChanged(() => setTurn((n) => n + 1)), []);
  useEffect(() => {
    let cancelled = false;
    void loadListingFixes().then((found) => { if (!cancelled) setFixes(found); });
    return () => { cancelled = true; };
  }, [turn]);
  return fixes;
}
