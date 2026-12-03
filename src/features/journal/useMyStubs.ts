import { createContext, useContext, useEffect } from 'react';
import type { StubRecord } from '@/types';

export interface MyStubsValue {
  /** Every stub the signed-in user owns, newest show first. Empty when signed out. */
  stubs: StubRecord[];
  /** True until the first answer arrives, from the device cache or the server. */
  loading: boolean;
  error: string | null;
  /** True when the list came from the device cache and the server has not answered yet. */
  fromCache: boolean;
}

export interface MyStubsContextValue extends MyStubsValue {
  /** Starts the shared load. Called by `useMyStubs`. */
  activate: () => void;
}

export const MyStubsContext = createContext<MyStubsContextValue | null>(null);

/**
 * The signed-in user's stubs, from the one shared load in `MyStubsProvider`. The load starts
 * the first time any screen asks, and stays live until sign-out.
 */
export function useMyStubs(): MyStubsValue {
  const context = useContext(MyStubsContext);
  if (!context) {
    throw new Error('useMyStubs must be used within a MyStubsProvider');
  }
  const { activate } = context;
  useEffect(() => { activate(); }, [activate]);
  return context;
}
