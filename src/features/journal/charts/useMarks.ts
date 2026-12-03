import { useCallback, useRef, useState, type KeyboardEvent } from 'react';

interface MarkProps {
  ref: (element: SVGGElement | null) => void;
  tabIndex: number;
  role: 'img';
  onFocus: () => void;
  onBlur: () => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onKeyDown: (event: KeyboardEvent<SVGGElement>) => void;
}

/**
 * Keyboard and pointer behaviour for the marks of a chart (its bars, columns or dots).
 * The chart is one stop in the tab order; inside it the arrow keys, Home and End move from
 * mark to mark. `shown` is the mark being pointed at or focused, for the readout line.
 */
export function useMarks(count: number, axis: 'x' | 'y'): { shown: number | null; markProps: (index: number) => MarkProps } {
  const marks = useRef<(SVGGElement | null)[]>([]);
  const [current, setCurrent] = useState(0);
  const [shown, setShown] = useState<number | null>(null);
  const tabStop = Math.min(current, Math.max(0, count - 1));

  const markProps = useCallback((index: number): MarkProps => ({
    ref: (element) => { marks.current[index] = element; },
    tabIndex: index === tabStop ? 0 : -1,
    role: 'img',
    onFocus: () => { setCurrent(index); setShown(index); },
    onBlur: () => setShown((value) => (value === index ? null : value)),
    onPointerEnter: () => setShown(index),
    onPointerLeave: () => setShown((value) => (value === index ? null : value)),
    onKeyDown: (event) => {
      const forward = axis === 'y' ? ['ArrowDown', 'ArrowRight'] : ['ArrowRight', 'ArrowDown'];
      const back = axis === 'y' ? ['ArrowUp', 'ArrowLeft'] : ['ArrowLeft', 'ArrowUp'];
      let next: number | null = null;
      if (forward.includes(event.key)) next = Math.min(count - 1, index + 1);
      else if (back.includes(event.key)) next = Math.max(0, index - 1);
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = count - 1;
      if (next === null) return;
      event.preventDefault();
      marks.current[next]?.focus();
    },
  }), [axis, count, tabStop]);

  return { shown, markProps };
}
