import { useCallback, useEffect, useRef, useState } from 'react';
import type { StubPhoto, StubRecord } from '@/types';
import { creditLine, photoAlt, safeLink } from '../lib/photos';

interface PhotoGalleryProps {
  photos: StubPhoto[];
  stub: Pick<StubRecord, 'artistName' | 'venueName'>;
}

const roundButton = 'inline-flex h-12 w-12 items-center justify-center rounded-full border-2 border-[#8f879c] text-xl text-[#f1eef6] hover:bg-[#2a2337] aria-disabled:cursor-not-allowed aria-disabled:border-[#4a4356] aria-disabled:text-[#8f879c] aria-disabled:hover:bg-transparent';

/**
 * Photos as a grid of buttons. Pressing one opens it large in a native dialog, which keeps
 * keyboard focus inside, closes on Escape, and hands focus back to the photo that opened it.
 * Arrow keys and the Previous and Next buttons move between photos.
 */
export function PhotoGallery({ photos, stub }: PhotoGalleryProps): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState<number | null>(null);
  const count = photos.length;

  const go = useCallback((delta: number) => {
    setIndex((current) => (current === null ? current : Math.min(count - 1, Math.max(0, current + delta))));
  }, [count]);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (index !== null && !element.open) element.showModal();
    if (index === null && element.open) element.close();
  }, [index]);

  const current = index === null ? null : photos[index];

  return (
    <>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
        {photos.map((photo, i) => (
          <li key={photo.storageRef ?? photo.url}>
            <button
              type="button"
              onClick={() => setIndex(i)}
              className="block aspect-square w-full overflow-hidden rounded-md border border-stub-border bg-stub-surface-hover"
            >
              <img
                src={photo.thumbUrl ?? photo.url}
                alt={`${photoAlt(photo, stub)} (photo ${i + 1} of ${count}, opens larger)`}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            </button>
            {creditLine(photo) && <p className="mt-1 break-words text-xs text-stub-muted">{creditLine(photo)}</p>}
          </li>
        ))}
      </ul>

      <dialog
        ref={dialog}
        className="sb-lightbox"
        aria-label="Photo viewer"
        onClose={() => setIndex(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
          if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
        }}
      >
        {current && index !== null && (
          <div className="grid h-full grid-rows-[auto_minmax(0,1fr)_auto]">
            <div className="flex items-center justify-between gap-3 p-3">
              <p aria-live="polite" className="font-mono text-sm">Photo {index + 1} of {count}</p>
              <button type="button" onClick={() => setIndex(null)} className={roundButton} aria-label="Close photo viewer">
                <span aria-hidden="true">✕</span>
              </button>
            </div>
            <div className="flex min-h-0 items-center gap-2 px-2">
              <button type="button" onClick={() => go(-1)} aria-disabled={index === 0} className={`${roundButton} shrink-0`} aria-label="Previous photo">
                <span aria-hidden="true">←</span>
              </button>
              <img src={current.url} alt={photoAlt(current, stub)} className="h-full min-h-0 w-full min-w-0 flex-1 object-contain" />
              <button type="button" onClick={() => go(1)} aria-disabled={index === count - 1} className={`${roundButton} shrink-0`} aria-label="Next photo">
                <span aria-hidden="true">→</span>
              </button>
            </div>
            <div className="p-3 text-center">
              {current.caption && <p className="text-base">{current.caption}</p>}
              {current.takenAt && !creditLine(current) && <p className="font-mono text-sm text-[#b2a9c2]">Taken {current.takenAt.replace('T', ' at ')}</p>}
              {creditLine(current) && (
                <p className="text-sm text-[#b2a9c2]">
                  {creditLine(current)}
                  {safeLink(current.sourceUrl) && (
                    <> · <a href={safeLink(current.sourceUrl)!} target="_blank" rel="noreferrer" className="inline-flex min-h-6 items-center text-[#f1eef6] underline underline-offset-4">
                      {current.sourceName?.trim() || 'Source'}<span className="sr-only"> (opens in a new tab)</span>
                    </a></>
                  )}
                </p>
              )}
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
