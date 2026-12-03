import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useAuth } from '@/contexts/AuthContext';
import { SectionTabs } from '@/features/journal/components/SectionTabs';
import { plural } from '@/features/journal/lib/format';
import type { Home } from '@/features/journal/lib/stats';
import { useMyStubs } from '@/features/journal/useMyStubs';
import { wrappedData, wrappedYears } from './wrapped/data';
import { buildSlides } from './wrapped/draw';
import { PALETTES, PALETTE_KEYS, type PaletteKey } from './wrapped/palettes';
import { canShareFiles, download, loadSlideImage, renderSlides, zipSlides, type RenderedSlide } from './wrapped/render';
import { StoryPlayer } from './wrapped/StoryPlayer';

const primary = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim disabled:cursor-not-allowed disabled:bg-stub-surface-hover disabled:text-stub-muted';
const quiet = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-4 text-sm font-medium text-stub-text hover:bg-stub-surface-hover';
const small = 'inline-flex min-h-9 items-center justify-center rounded-lg border border-stub-border-light px-3 text-sm font-medium text-stub-text hover:bg-stub-surface-hover';
const fieldLabel = 'mb-1 block font-mono text-xs uppercase tracking-wider text-stub-muted';

/** A year of shows as story slides, ready to post. */
export function WrappedPage(): React.JSX.Element {
  const id = useId();
  const { userData } = useAuth();
  const { stubs, loading } = useMyStubs();

  const years = useMemo(() => wrappedYears(stubs), [stubs]);
  const [chosenYear, setChosenYear] = useState('');
  const [palette, setPalette] = useState<PaletteKey>('stage');
  const [slides, setSlides] = useState<RenderedSlide[]>([]);
  const [madeYear, setMadeYear] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [storyOpen, setStoryOpen] = useState(false);
  const [storyStatus, setStoryStatus] = useState('');
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const focusResult = useRef(false);
  const sharing = useMemo(() => canShareFiles(), []);

  // The year offered first: the newest with more than three shows, else the newest.
  const year = chosenYear || years.find((y) => y.count > 3)?.year || years[0]?.year || '';

  const homeCity = userData?.location?.city;
  const homeState = userData?.location?.state;
  const homeLat = userData?.location?.lat;
  const homeLng = userData?.location?.lng;
  const home = useMemo<Home | null>(
    () => (homeCity && typeof homeLat === 'number' && typeof homeLng === 'number' ? { city: homeCity, state: homeState, lat: homeLat, lng: homeLng } : null),
    [homeCity, homeState, homeLat, homeLng],
  );

  // Free the pictures held in memory when they are replaced or the page is left.
  useEffect(() => () => { slides.forEach((s) => URL.revokeObjectURL(s.url)); }, [slides]);

  // After "Make my Wrapped", move to the heading above the new slides, once they are on the page.
  useEffect(() => {
    if (!focusResult.current || slides.length === 0) return;
    focusResult.current = false;
    resultHeading.current?.focus();
  }, [slides]);

  async function make(forYear: string, withPalette: PaletteKey, moveFocus: boolean): Promise<void> {
    const data = wrappedData(stubs, forYear, home);
    if (!data) { setStatus(`No shows in ${forYear}.`); return; }
    setBusy(true);
    setStatus(`Making your ${forYear} slides…`);
    try {
      const images = await Promise.all(data.photos.map((p) => loadSlideImage(p.photo.url)));
      const rendered = await renderSlides(buildSlides(data, withPalette, images), forYear);
      focusResult.current = moveFocus;
      setSlides(rendered);
      setMadeYear(forYear);
      setStatus(`Made ${plural(rendered.length, 'slide')} for ${forYear} in ${PALETTES[withPalette].name}.`);
    } catch {
      setStatus('The slides could not be made in this browser. Try again, or try another browser.');
    } finally {
      setBusy(false);
    }
  }

  function choosePalette(next: PaletteKey): void {
    setPalette(next);
    // Slides already on the page are redrawn in the new colours straight away.
    if (slides.length > 0 && madeYear) void make(madeYear, next, false);
  }

  async function shareSlide(index: number, report: (text: string) => void): Promise<void> {
    const slide = slides[index];
    if (!slide) return;
    if (sharing) {
      try {
        await navigator.share({ files: [new File([slide.blob], slide.fileName, { type: 'image/png' })], title: `Showbook Wrapped ${madeYear}`, text: slide.alt });
        report(`Shared slide ${index + 1}.`);
      } catch (err) {
        if ((err as { name?: string }).name !== 'AbortError') report('Sharing did not work here. Use Download instead.');
      }
      return;
    }
    download(slide.url, slide.fileName);
    report(`This browser cannot share pictures directly, so slide ${index + 1} was downloaded. Send it to your phone, then add it to your story there.`);
  }

  async function shareAll(): Promise<void> {
    try {
      await navigator.share({
        files: slides.map((s) => new File([s.blob], s.fileName, { type: 'image/png' })),
        title: `Showbook Wrapped ${madeYear}`,
        text: slides[0]?.alt,
      });
    } catch (err) {
      if ((err as { name?: string }).name !== 'AbortError') setStatus('Sharing did not work here. Use Download instead.');
    }
  }

  async function downloadAll(): Promise<void> {
    const url = URL.createObjectURL(await zipSlides(slides));
    download(url, `showbook-wrapped-${madeYear}.zip`);
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setStatus(`Downloaded showbook-wrapped-${madeYear}.zip, with every slide and a descriptions file.`);
  }

  async function copyDescription(index: number): Promise<void> {
    const slide = slides[index];
    try {
      await navigator.clipboard.writeText(slide.alt);
      setStatus(`Copied the description of slide ${index + 1}.`);
    } catch {
      // Copying can be blocked; show the words so they can be selected by hand.
      setStatus(slide.alt);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-28 pt-4">
      <Helmet><title>Wrapped — Make — The Stub Live</title></Helmet>

      <header className="mb-3">
        <p className="font-mono text-sm uppercase tracking-wider text-stub-muted">
          <Link to="/make" className="inline-flex min-h-6 items-center text-stub-amber underline underline-offset-4">Make</Link> · Wrapped
        </p>
        <h1 className="sb-display sb-print mt-1 text-5xl text-stub-text sm:text-6xl">Showbook Wrapped</h1>
        <p className="mt-2 max-w-prose text-sm text-stub-muted">
          Your year in shows as story slides (1080 by 1920), ready to post. They use your own photos and the numbers.
          The names of who came along stay off them.
        </p>
      </header>

      <SectionTabs />

      {loading && <p role="status" className="py-16 text-center text-stub-muted">Loading your shows…</p>}

      {!loading && years.length === 0 && (
        <div className="py-16 text-center">
          <h2 className="font-display text-3xl font-extrabold uppercase text-stub-text">Nothing to wrap yet</h2>
          <p className="mx-auto mt-2 max-w-sm text-stub-muted">Add the shows you went to, and a year of them becomes a set of slides.</p>
          <Link to="/create" className={`${primary} mt-6`}>Add a show</Link>
        </div>
      )}

      {!loading && years.length > 0 && (
        <>
          <form
            className="mt-4 rounded-lg border-2 border-stub-text bg-stub-surface p-4"
            onSubmit={(e) => { e.preventDefault(); void make(year, palette, true); }}
          >
            <div className="max-w-xs">
              <label htmlFor={`${id}-year`} className={fieldLabel}>Year</label>
              <select id={`${id}-year`} value={year} onChange={(e) => setChosenYear(e.target.value)} className="min-h-11 w-full rounded-lg border bg-stub-surface px-3 text-base text-stub-text">
                {years.map((y) => <option key={y.year} value={y.year}>{y.year} ({plural(y.count, 'show')})</option>)}
              </select>
            </div>
            <fieldset className="mt-3">
              <legend className={fieldLabel}>Colours</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                {PALETTE_KEYS.map((key) => (
                  <label key={key} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-stub-text">
                    <input type="radio" name={`${id}-palette`} checked={palette === key} onChange={() => choosePalette(key)} className="h-5 w-5 accent-[var(--color-stub-amber)]" />
                    <span aria-hidden="true" className="sb-keep-colours flex overflow-hidden rounded border border-stub-border-light">
                      {PALETTES[key].themes.map(([bg], i) => <span key={i} className="block h-5 w-4" style={{ background: bg }} />)}
                    </span>
                    {PALETTES[key].name}
                  </label>
                ))}
              </div>
            </fieldset>
            <button type="submit" disabled={busy} className={`${primary} mt-3`}>{busy ? 'Making…' : 'Make my Wrapped'}</button>
            <p role="status" className="mt-2 min-h-5 break-words text-sm text-stub-text">{status}</p>
          </form>

          {slides.length > 0 && (
            <section aria-labelledby={`${id}-result`} className="mt-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <h2 id={`${id}-result`} ref={resultHeading} tabIndex={-1} className="font-display text-3xl font-extrabold uppercase text-stub-text">
                  Your {madeYear} in {plural(slides.length, 'slide')}
                </h2>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => { setStoryStatus(''); setStoryOpen(true); }} className={primary}>Play as a story</button>
                  <button type="button" onClick={() => { void downloadAll(); }} className={quiet}>Download all (zip)</button>
                  {sharing && <button type="button" onClick={() => { void shareAll(); }} className={quiet}>Share all</button>}
                </div>
              </div>
              <p className="mt-2 max-w-prose text-sm text-stub-muted">
                {sharing
                  ? 'Share opens your device’s share sheet. On a phone, choose Instagram, then Stories.'
                  : 'To post a slide to a story, download it, send it to your phone, and add it to your story there.'}
              </p>
              <p className="mt-1 max-w-prose text-sm text-stub-muted">
                Each slide has a written description. Paste it as the picture’s description (alt text) when you post, so people
                using screen readers get the story too.
              </p>

              <ol className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {slides.map((slide, i) => (
                  <li key={slide.fileName}>
                    <img src={slide.url} alt={slide.alt} width={270} height={480} className="h-auto w-full rounded-md border border-stub-border" />
                    <p className="mt-1 text-sm font-semibold text-stub-text">{i + 1}. {slide.label}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <a href={slide.url} download={slide.fileName} className={small}>Download<span className="sr-only"> slide {i + 1}</span></a>
                      <button type="button" onClick={() => { void shareSlide(i, setStatus); }} className={small}>Share<span className="sr-only"> slide {i + 1}</span></button>
                      <button type="button" onClick={() => { void copyDescription(i); }} className={small}>Copy description<span className="sr-only"> of slide {i + 1}</span></button>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}

      {storyOpen && slides.length > 0 && (
        <StoryPlayer
          slides={slides}
          year={madeYear}
          status={storyStatus}
          onClose={() => setStoryOpen(false)}
          onShare={(i) => { void shareSlide(i, setStoryStatus); }}
          onDownload={(i) => { download(slides[i].url, slides[i].fileName); setStoryStatus(`Downloaded slide ${i + 1}.`); }}
        />
      )}
    </div>
  );
}
