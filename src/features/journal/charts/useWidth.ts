import { useEffect, useRef, useState, type RefObject } from 'react';

/**
 * The width of an element, kept up to date as it resizes. Charts draw at their real pixel
 * width instead of scaling a fixed drawing, so their text stays the same size on a phone.
 */
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}
