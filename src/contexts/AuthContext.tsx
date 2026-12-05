import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  GoogleAuthProvider,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, setDoc, Timestamp } from 'firebase/firestore';
import { auth, db, isFirebaseConfigured, clearLocalCache } from '@/services/firebase/config';
import { ensureProfile, handleFor } from '@/services/firebase/profiles';
import type { UserData } from '@/types';
import { getStoredLocation } from '@/contexts/LocationContext';

interface AuthContextValue {
  user: User | null;
  userData: UserData | null;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshUserData: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const googleProvider = new GoogleAuthProvider();

/** Create a UserData document in Firestore for a new user */
async function ensureUserDoc(firebaseUser: User): Promise<UserData> {
  const userRef = doc(db, 'users', firebaseUser.uid);
  const snapshot = await getDoc(userRef);

  if (snapshot.exists()) {
    const existing = snapshot.data() as UserData;
    // Accounts made before public profiles existed get theirs now. Not fatal if it fails.
    await ensureProfile(firebaseUser.uid, existing).catch((err) => console.warn('Could not make the public profile:', err));
    return existing;
  }

  // Create new user doc from Google profile
  const now = Timestamp.now();
  const homeAtSignUp = getStoredLocation();
  const newUser: UserData = {
    id: firebaseUser.uid,
    displayName: firebaseUser.displayName ?? 'Music Fan',
    handle: handleFor(firebaseUser.displayName),
    avatar: firebaseUser.photoURL ?? '',
    bio: '',
    // Home is the place they chose in this browser, if any. No guessed city.
    ...(homeAtSignUp ? { location: homeAtSignUp } : {}),
    musicPreferences: { genres: [], moods: [], freeformDescription: '' },
    spotifyConnected: false,
    appleMusicConnected: false,
    stats: { totalShows: 0, totalVenues: 0, totalArtists: 0, memberSince: now },
    following: [],
    followers: [],
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(userRef, newUser);
  await ensureProfile(firebaseUser.uid, newUser).catch((err) => console.warn('Could not make the public profile:', err));
  return newUser;
}

export function AuthProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [user, setUser] = useState<User | null>(null);
  const [userData, setUserData] = useState<UserData | null>(null);
  const [loading, setLoading] = useState(isFirebaseConfigured);

  // Handle redirect result on page load
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    getRedirectResult(auth).catch(() => {
      // Redirect result is empty on normal page loads — ignore
    });
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          const data = await ensureUserDoc(firebaseUser);
          setUserData(data);
        } catch (err) {
          console.warn('Failed to load/create user doc:', err);
        }
      } else {
        setUserData(null);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  async function signInWithGoogle(): Promise<void> {
    if (!isFirebaseConfigured) return;
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      // If popup blocked (common on mobile/strict browsers), fall back to redirect
      if ((err as { code?: string }).code === 'auth/popup-blocked') {
        await signInWithRedirect(auth, googleProvider);
      } else {
        throw err;
      }
    }
  }

  async function signOut(): Promise<void> {
    if (!isFirebaseConfigured) return;
    await firebaseSignOut(auth);
    setUserData(null);
    // Remove the signed-out user's cached stubs from this device, then start clean.
    await clearLocalCache();
    window.location.assign('/');
  }

  function refreshUserData(): void {
    if (!user) return;
    ensureUserDoc(user).then(setUserData).catch(() => {});
  }

  return (
    <AuthContext.Provider value={{ user, userData, loading, signInWithGoogle, signOut, refreshUserData }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
