import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';

export const ALICE = 'alice';
export const BOB = 'bob';

/** A test environment loaded with the real rules files from the repository root. */
export function startEnvironment(): Promise<RulesTestEnvironment> {
  return initializeTestEnvironment({
    projectId: 'demo-stub-live',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
    storage: { rules: readFileSync('storage.rules', 'utf8') },
  });
}

/** The smallest stub the app writes. */
export function stub(userId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    userId,
    artistName: 'Cory Wong',
    venueName: 'The National',
    visibility: 'private',
    status: 'attended',
    photos: [],
    reactions: [],
    comments: [],
    ...extra,
  };
}
