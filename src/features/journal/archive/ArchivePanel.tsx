import { useId, useRef, useState } from 'react';
import { getBlob, ref } from 'firebase/storage';
import { Download } from 'lucide-react';
import { storage } from '@/services/firebase/config';
import { zipBytes, type ZipEntry } from '@/features/make/wrapped/zip';
import { download } from '@/features/make/wrapped/render';
import { toIsoDay } from '../lib/dates';
import { useMyStubs } from '../useMyStubs';
import { archiveCsv, archiveJson, archiveReadme, photoFilesFor, photoYears } from './archive';

const encoder = new TextEncoder();
const button = 'inline-flex min-h-11 items-center gap-2 rounded-full border border-stub-amber px-4 font-semibold text-stub-amber hover:bg-stub-amber/10';

function save(entries: ZipEntry[], fileName: string): void {
  const url = URL.createObjectURL(new Blob([zipBytes(entries) as BlobPart], { type: 'application/zip' }));
  download(url, fileName);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** "Download my archive": the data in one file, the photos a year at a time. */
export function ArchivePanel(): React.JSX.Element {
  const { stubs, loading } = useMyStubs();
  const years = photoYears(stubs);
  const [year, setYear] = useState('');
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const cancelled = useRef(false);
  const yearId = useId();
  const chosenYear = year || years[0]?.year || '';

  function downloadData(): void {
    const now = new Date();
    save([
      { name: 'README.txt', data: encoder.encode(archiveReadme(stubs, now)) },
      { name: 'showbook.csv', data: encoder.encode(archiveCsv(stubs)) },
      { name: 'showbook.json', data: encoder.encode(archiveJson(stubs, now)) },
    ], `showbook-${toIsoDay(now)}.zip`);
    setStatus(`Downloaded ${stubs.length} ${stubs.length === 1 ? 'show' : 'shows'}.`);
  }

  async function downloadPhotos(): Promise<void> {
    if (progress) return;
    const files = photoFilesFor(stubs, chosenYear);
    cancelled.current = false;
    setStatus(`Getting ${files.length} photos from ${chosenYear}…`);
    setProgress({ done: 0, total: files.length });
    const entries: ZipEntry[] = [];
    const missing: string[] = [];
    for (const [i, file] of files.entries()) {
      if (cancelled.current) break;
      try {
        const blob = await getBlob(ref(storage, file.storageRef));
        entries.push({ name: file.path, data: new Uint8Array(await blob.arrayBuffer()) });
      } catch {
        missing.push(file.path);
      }
      setProgress({ done: i + 1, total: files.length });
    }
    setProgress(null);
    if (cancelled.current) {
      setStatus('Stopped. Nothing was downloaded.');
      return;
    }
    if (missing.length > 0) {
      entries.push({ name: 'MISSING.txt', data: encoder.encode(`These photos could not be downloaded:\r\n${missing.join('\r\n')}\r\n`) });
    }
    save(entries, `showbook-photos-${chosenYear}.zip`);
    setStatus(missing.length > 0
      ? `Downloaded ${files.length - missing.length} of ${files.length} photos. ${missing.length} could not be fetched; MISSING.txt in the file lists them.`
      : `Downloaded ${files.length} photos from ${chosenYear}.`);
  }

  if (loading) return <p className="text-sm text-stub-muted">Loading your shows…</p>;

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-stub-text mb-2">
          Every show, with setlists, ratings, notes and who you went with, as a spreadsheet (CSV) and
          as JSON. It includes private things, so keep it somewhere private.
        </p>
        <button type="button" className={button} onClick={downloadData} disabled={stubs.length === 0}>
          <Download className="h-4 w-4" aria-hidden="true" />
          Download my shows
        </button>
      </div>

      {years.length > 0 && (
        <div>
          <p className="text-sm text-stub-text mb-2">Your photos, a year at a time, each show in its own folder.</p>
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor={yearId} className="text-sm text-stub-text">Year</label>
            <select
              id={yearId}
              value={chosenYear}
              onChange={(e) => setYear(e.target.value)}
              disabled={!!progress}
              className="min-h-11 rounded-lg border border-stub-border-light bg-stub-surface px-3 text-stub-text"
            >
              {years.map((y) => <option key={y.year} value={y.year}>{y.year} ({y.count} {y.count === 1 ? 'photo' : 'photos'})</option>)}
            </select>
            {progress ? (
              <button type="button" className={button} onClick={() => { cancelled.current = true; }}>Cancel</button>
            ) : (
              <button type="button" className={button} onClick={() => void downloadPhotos()}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Download photos
              </button>
            )}
          </div>
          {progress && (
            <progress
              className="mt-3 h-2 w-full accent-[var(--color-stub-amber)]"
              value={progress.done}
              max={progress.total}
              aria-label={`Photos downloaded: ${progress.done} of ${progress.total}`}
            />
          )}
        </div>
      )}

      {/* Spoken at the start and the end, not at every photo. */}
      <p role="status" className="text-sm text-stub-text">{status}</p>
    </div>
  );
}
