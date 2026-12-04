import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import { DEFAULT_LOCATION } from '@/services/api/config';
import type { UserLocation } from '@/types';

interface LocationContextValue {
  location: UserLocation;
  isDetecting: boolean;
  locationSource: 'auto' | 'manual' | 'default';
  /** Why the last "use my location" did not work, or null. */
  detectError: string | null;
  setLocation: (location: UserLocation) => void;
  /** Ask the device where it is. Resolves true when the location changed. */
  detectLocation: () => Promise<boolean>;
}

const STORAGE_KEY = 'stub:user-location';

const LocationContext = createContext<LocationContextValue | null>(null);

function loadSavedLocation(): UserLocation | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.lat === 'number' && typeof parsed.lng === 'number' && parsed.city) {
      return parsed as UserLocation;
    }
  } catch { /* ignore */ }
  return null;
}

function saveLocation(location: UserLocation): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(location));
  } catch { /* ignore */ }
}

const defaultLocation: UserLocation = {
  city: DEFAULT_LOCATION.city,
  state: DEFAULT_LOCATION.state,
  lat: DEFAULT_LOCATION.lat,
  lng: DEFAULT_LOCATION.lng,
  radiusMiles: DEFAULT_LOCATION.radiusMiles,
};

/** Non-hook accessor for stored location — safe to call outside React components */
export function getStoredLocation(): UserLocation {
  return loadSavedLocation() ?? defaultLocation;
}

export function LocationProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [location, setLocationState] = useState<UserLocation>(() => loadSavedLocation() ?? defaultLocation);
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [locationSource, setLocationSource] = useState<'auto' | 'manual' | 'default'>(() => {
    return loadSavedLocation() ? 'manual' : 'default';
  });

  const setLocation = useCallback((loc: UserLocation) => {
    setLocationState(loc);
    setLocationSource('manual');
    setDetectError(null);
    saveLocation(loc);
  }, []);

  const detectLocation = useCallback(async (): Promise<boolean> => {
    if (!navigator.geolocation) {
      setDetectError('This browser cannot share your location. Choose a city instead.');
      return false;
    }

    setIsDetecting(true);
    setDetectError(null);
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 5000,
          maximumAge: 300000, // 5 min cache
        });
      });

      // Dynamic import to avoid loading city data until needed
      const { findNearestCity } = await import('@/utils/geo');
      const nearest = await findNearestCity(position.coords.latitude, position.coords.longitude);

      const detectedLocation: UserLocation = {
        city: nearest.city,
        state: nearest.state,
        lat: nearest.lat,
        lng: nearest.lng,
        radiusMiles: location.radiusMiles, // preserve user's radius preference
      };

      setLocationState(detectedLocation);
      setLocationSource('auto');
      saveLocation(detectedLocation);
      return true;
    } catch {
      // Denied or failed: keep the current location, and say why nothing changed.
      setDetectError('Your location was not shared. Choose a city instead, or allow location for this site in your browser settings.');
      return false;
    } finally {
      setIsDetecting(false);
    }
  }, [location.radiusMiles]);

  // With no saved location, find it silently only where the person has already allowed it.
  // Otherwise wait for them to ask: a permission prompt on arrival, before they have done
  // anything, is easy to refuse by reflex and hard to undo.
  useEffect(() => {
    if (loadSavedLocation() || !navigator.geolocation || !navigator.permissions?.query) return;
    navigator.permissions.query({ name: 'geolocation' })
      .then((status) => { if (status.state === 'granted') void detectLocation(); })
      .catch(() => { /* permissions API unavailable: wait for the button */ });
  }, [detectLocation]);

  return (
    <LocationContext.Provider value={{ location, isDetecting, locationSource, detectError, setLocation, detectLocation }}>
      {children}
    </LocationContext.Provider>
  );
}

export function useLocation(): LocationContextValue {
  const context = useContext(LocationContext);
  if (!context) {
    throw new Error('useLocation must be used within a LocationProvider');
  }
  return context;
}
