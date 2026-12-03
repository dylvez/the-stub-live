import type { Candidate } from './match';
import type { ParsedRow } from './parse';

export type ImportSource = 'paste' | 'csv';

/** Where a row is: waiting to be looked up, looked up (with its result), or failed. */
export type RowStatus = 'pending' | 'exact' | 'likely' | 'unmatched' | 'error';

/** One line of an import, as stored in users/{uid}/imports/{batchId}/rows/{key}. */
export interface ImportRow extends ParsedRow {
  status: RowStatus;
  candidates: Candidate[];
  /** Which candidate the person chose; -1 for none. */
  choice: number;
  /** Whether to save this row. Unset means "use the default" (see build.ts). */
  include?: boolean;
  /** Why the lookup failed, in plain words. */
  error?: string;
}

/** One import, as stored in users/{uid}/imports/{batchId}. */
export interface ImportBatch {
  id: string;
  source: ImportSource;
  /** matching: lookups under way. review: ready to check and save. saved, undone: finished. */
  status: 'matching' | 'review' | 'saved' | 'undone';
  rowCount: number;
  createdAt: Date;
  updatedAt: Date;
  savedAt?: Date;
  /** Ids of the stubs this import created. */
  stubIds?: string[];
  undoneAt?: Date;
}

/** How long after saving an import can still be undone. */
export const UNDO_DAYS = 30;
