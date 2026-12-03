import { useEffect, useReducer, useRef } from 'react';
import type { RenderedSlide } from './render';

interface StoryPlayerProps {
  slides: RenderedSlide[];
  year: string;
  /** Called after the story has closed, by its Close button or the Escape key. */
  onClose: () => void;
  onShare: (index: number) => void;
  onDownload: (index: number) => void;
  /** A line of feedback to show, such as "Shared slide 3." */
  status: string;
}

/** How long each slide stays up when the story is playing. */
const SLIDE_MS = 5000;
const TICK_MS = 100;

interface Playback {
  index: number;
  /** Milliseconds the current slide has been up. */
  elapsed: number;
  paused: boolean;
}

type Action =
  | { type: 'tick'; last: number }
  | { type: 'go'; to: number; last: number }
  | { type: 'toggle'; last: number }
  | { type: 'pause' };

function playback(state: Playback, action: Action): Playback {
  switch (action.type) {
    case 'tick': {
      if (state.paused) return state;
      const elapsed = state.elapsed + TICK_MS;
      if (elapsed < SLIDE_MS) return { ...state, elapsed };
      // Time is up: move on, or stop on the last slide.
      if (state.index >= action.last) return { index: action.last, elapsed: SLIDE_MS, paused: true };
      return { index: state.index + 1, elapsed: 0, paused: false };
    }
    case 'go': {
      if (action.to > action.last) return { index: action.last, elapsed: SLIDE_MS, paused: true };
      return { ...state, index: Math.max(0, action.to), elapsed: 0 };
    }
    case 'toggle': {
      const finished = state.paused && state.index >= action.last && state.elapsed >= SLIDE_MS;
      if (finished) return { index: 0, elapsed: 0, paused: false };
      return { ...state, paused: !state.paused };
    }
    case 'pause':
      return { ...state, paused: true };
  }
}

function startPaused(): Playback {
  const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return { index: 0, elapsed: 0, paused: reduce };
}

const round = 'inline-flex h-12 min-w-12 items-center justify-center rounded-full border-2 border-[#8f879c] px-3 text-base font-semibold text-[#f1eef6] hover:bg-[#2a2337] aria-disabled:cursor-not-allowed aria-disabled:border-[#4a4356] aria-disabled:text-[#8f879c] aria-disabled:hover:bg-transparent';

/**
 * The slides as a full-screen story: each stays up for five seconds, with Pause, Previous and
 * Next, the arrow keys and swipe. With Reduce Motion on it starts paused and does not move by
 * itself until Play is pressed. It always stops on the last slide. Mount it to open it.
 */
export function StoryPlayer({ slides, year, onClose, onShare, onDownload, status }: StoryPlayerProps): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const swipeStart = useRef<number | null>(null);
  const [state, dispatch] = useReducer(playback, undefined, startPaused);
  const count = slides.length;
  const last = Math.max(0, count - 1);
  const { index, elapsed, paused } = state;

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) {
      element.showModal();
      toggle.current?.focus();
    }
  }, []);

  // The clock. It only runs while the story is playing.
  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => dispatch({ type: 'tick', last }), TICK_MS);
    return () => window.clearInterval(timer);
  }, [paused, last]);

  const slide = slides[Math.min(index, last)];
  const finished = paused && index >= last && elapsed >= SLIDE_MS;

  return (
    <dialog
      ref={dialog}
      className="sb-lightbox"
      aria-label={`Showbook Wrapped ${year}, as a story`}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') { e.preventDefault(); dispatch({ type: 'go', to: index - 1, last }); }
        if (e.key === 'ArrowRight') { e.preventDefault(); dispatch({ type: 'go', to: index + 1, last }); }
      }}
    >
      {slide && (
        // On a short screen (or zoomed far in) the slide keeps a readable height and the story scrolls.
        <div className="mx-auto grid h-full max-w-xl grid-rows-[auto_minmax(16rem,1fr)_auto] gap-2 p-3">
          <div>
            <div aria-hidden="true" className="sb-keep-colours flex gap-1">
              {slides.map((s, i) => (
                <span key={s.fileName} className="h-1 flex-1 overflow-hidden rounded-full bg-[#4a4356]">
                  <span className="block h-full bg-[#f1eef6]" style={{ width: `${i < index ? 100 : i === index ? Math.min(100, (elapsed / SLIDE_MS) * 100) : 0}%` }} />
                </span>
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="font-mono text-sm">Slide {index + 1} of {count}: {slide.label}</p>
              <button type="button" onClick={() => dialog.current?.close()} className={round} aria-label="Close the story">
                <span aria-hidden="true">✕</span>
              </button>
            </div>
          </div>

          <div
            className="flex min-h-0 items-center justify-center"
            style={{ touchAction: 'pan-y' }}
            onPointerDown={(e) => { swipeStart.current = e.clientX; }}
            onPointerUp={(e) => {
              if (swipeStart.current === null) return;
              const moved = e.clientX - swipeStart.current;
              swipeStart.current = null;
              if (Math.abs(moved) > 40) dispatch({ type: 'go', to: index + (moved < 0 ? 1 : -1), last });
            }}
          >
            <img src={slide.url} alt={slide.alt} className="max-h-full max-w-full rounded-md object-contain" draggable={false} />
          </div>

          <div>
            {/* Said aloud when the slide changes. The full description is the picture's alt text. */}
            <p aria-live="polite" className="sr-only">Slide {index + 1} of {count}: {slide.label}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {/* Previous and Next stay focusable at either end, so the keyboard never loses its place. */}
              <button type="button" onClick={() => { if (index > 0) dispatch({ type: 'go', to: index - 1, last }); }} aria-disabled={index === 0} className={round}>Previous</button>
              <button ref={toggle} type="button" onClick={() => dispatch({ type: 'toggle', last })} className={round}>
                {finished ? 'Play again' : paused ? 'Play' : 'Pause'}
              </button>
              <button type="button" onClick={() => { if (index < last) dispatch({ type: 'go', to: index + 1, last }); }} aria-disabled={index >= last} className={round}>Next</button>
              <button type="button" onClick={() => { dispatch({ type: 'pause' }); onShare(index); }} className={round}>Share</button>
              <button type="button" onClick={() => onDownload(index)} className={round}>Download</button>
            </div>
            <p role="status" className="mt-2 min-h-5 text-center text-sm text-[#b2a9c2]">{status}</p>
          </div>
        </div>
      )}
    </dialog>
  );
}
