import { useSyncExternalStore } from 'react';

export type ThemeName = 'night' | 'stage' | 'mono';

export const THEMES: { name: ThemeName; label: string; description: string; pageColor: string }[] = [
  { name: 'night', label: 'Night', description: 'Near-black with amber, the original look', pageColor: '#0a0a12' },
  { name: 'stage', label: 'Stage light', description: 'Light paper with dark amber', pageColor: '#eceaf0' },
  { name: 'mono', label: 'Mono', description: 'Black on white', pageColor: '#ffffff' },
];

const STORAGE_KEY = 'stub:theme';
const CHANGE_EVENT = 'stub:theme-change';

const isTheme = (value: unknown): value is ThemeName =>
  value === 'night' || value === 'stage' || value === 'mono';

/** The theme in use now. index.html sets it before the first paint. */
export function getTheme(): ThemeName {
  const current = document.documentElement.getAttribute('data-theme');
  return isTheme(current) ? current : 'night';
}

/** Switch theme and remember the choice on this device. */
export function setTheme(theme: ThemeName): void {
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Storage can be blocked; the theme still applies until the page closes.
  }
  const pageColor = THEMES.find((t) => t.name === theme)?.pageColor;
  if (pageColor) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', pageColor);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => window.removeEventListener(CHANGE_EVENT, onChange);
}

/** The current theme, re-rendering when it changes. */
export function useTheme(): ThemeName {
  return useSyncExternalStore(subscribe, getTheme, () => 'night');
}
