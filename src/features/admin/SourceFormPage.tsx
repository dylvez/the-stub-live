import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui';
import { NotFound } from '@/components/layout/NotFound';
import { getSource, listRooms } from '@/services/firebase/admin';
import { actionProblem, previewSource, saveRoom, saveSource } from '@/services/firebase/adminActions';
import type { AdminRecord, Region, Room, SourceInfo, SourcePreview } from '@/types/admin';
import { RegionFrame } from './RegionFrame';
import { Field, control } from './Field';
import { kindWords, lines, parsePosition } from './lib/forms';

type Tried = { address: string; prefix: string; result: SourcePreview | { problem: string } };

const plainButton = 'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border-2 border-stub-text bg-transparent px-4 text-sm font-semibold text-stub-text hover:bg-stub-surface-hover aria-disabled:cursor-not-allowed aria-disabled:opacity-50';

const isProblem = (result: SourcePreview | { problem: string }): result is { problem: string } => 'problem' in result;

/** "2026-12-08", "20:00" as "Tue, Dec 8, 8:00 PM". The day and time are already the venue's own. */
function whenWords(day: string, time: string | null): string {
  const date = new Date(`${day}T${time ?? '12:00'}:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  const dayWords = date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return time ? `${dayWords}, ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })}` : dayWords;
}

interface FoundProps {
  tried: Tried;
  onUsePrefix: (prefix: string) => void;
  busy: boolean;
}

/** What "Try it" came back with, in words. */
function Found({ tried, onUsePrefix, busy }: FoundProps): React.JSX.Element {
  const { result } = tried;
  if (isProblem(result)) return <p role="alert" className="mt-2 font-semibold text-stub-coral">{result.problem}</p>;

  if (!result.kind) {
    if (tried.prefix) {
      return (
        <p className="mt-2 text-stub-text">
          {result.found === 0
            ? 'No pages were found under that address. Check where the show pages are, and try again.'
            : `${result.found} pages were found under that address, but the ${result.pagesRead - 1} that were read carried no show details. This site may need a reader written for it: tell the owner.`}
        </p>
      );
    }
    return (
      <>
        <p className="mt-2 text-stub-text">No show details were found on this page.</p>
        {result.groups.length > 0 ? (
          <>
            <p className="mt-2 text-stub-text">Each show may have a page of its own. This page links into these folders. Choose the one that holds the show pages, and the reader will try again:</p>
            <ul className="mt-2 space-y-2">
              {result.groups.map((group) => (
                <li key={group.prefix}>
                  {/* Not disabled while reading, so the keyboard's place is not lost; a second press does nothing. */}
                  <button type="button" aria-disabled={busy || undefined} onClick={() => onUsePrefix(group.prefix)} className={`${plainButton} h-auto py-2 text-left`}>
                    <span className="break-all">{group.prefix.replace(/^https?:\/\//, '')}</span>
                    <span className="ml-2 shrink-0 font-normal text-stub-muted">{group.count} pages</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-2 text-stub-text">This site may need a reader written for it: tell the owner.</p>
        )}
      </>
    );
  }

  return (
    <>
      <p className="mt-2 font-semibold text-stub-text">The reader can read this site.</p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-stub-muted">Read as</dt>
        <dd className="text-stub-text">{kindWords(result.kind)}</dd>
        <dt className="text-stub-muted">Found</dt>
        <dd className="text-stub-text">
          {result.kind === 'jsonld-pages'
            ? `${result.found} show pages. The first ${result.pagesRead - 1} were read for this try${result.unrecognised ? `, and ${result.unrecognised} of them carried no show details` : ''}.`
            : `${result.found} shows, ${result.upcoming} of them still to come.`}
        </dd>
      </dl>
      {result.sample.length > 0 && (
        <>
          <p className="mt-3 text-sm font-semibold text-stub-text">The first {result.sample.length}:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-stub-text">
            {result.sample.map((show, i) => (
              <li key={`${show.title}-${show.day}-${i}`}>
                {show.title}
                <span className="text-stub-muted"> · {whenWords(show.day, show.time)}{show.place ? ` · ${show.place}` : ''}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

interface FormProps {
  region: Region;
  admin: AdminRecord;
  existing: SourceInfo | null;
}

function SourceForm({ region, existing }: FormProps): React.JSX.Element {
  const navigate = useNavigate();
  const sourcesPath = `/admin/${encodeURIComponent(region.id)}/sources`;

  const [address, setAddress] = useState(existing?.listUrls[0] ?? '');
  const [more, setMore] = useState(existing ? existing.listUrls.slice(1).join('\n') : '');
  const [prefix, setPrefix] = useState(existing?.linkPrefix ?? '');
  const [tried, setTried] = useState<Tried | null>(null);
  const [trying, setTrying] = useState(false);

  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [roomMap, setRoomMap] = useState<Record<string, string>>(existing?.roomMap ?? {});
  const [defaultRoom, setDefaultRoom] = useState(existing?.defaultRoom ?? '');

  const [adding, setAdding] = useState(false);
  const [room, setRoom] = useState({ name: '', address: '', city: '', state: region.state, position: '' });
  const [roomProblem, setRoomProblem] = useState('');
  const [roomNote, setRoomNote] = useState('');
  const [savingRoom, setSavingRoom] = useState(false);

  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');

  const foundHeading = useRef<HTMLHeadingElement>(null);
  const roomNoteRef = useRef<HTMLParagraphElement>(null);
  const problemRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let cancelled = false;
    listRooms(region.id).then((found) => { if (!cancelled) setRooms(found); }).catch(() => { if (!cancelled) setRooms([]); });
    return () => { cancelled = true; };
  }, [region.id]);

  useEffect(() => { if (tried) foundHeading.current?.focus(); }, [tried]);
  useEffect(() => { if (roomNote) roomNoteRef.current?.focus(); }, [roomNote]);
  useEffect(() => { if (problem) problemRef.current?.focus(); }, [problem]);

  // The reader's kind for what is typed now: from a try of exactly this address, or, when
  // changing a source whose addresses were left alone, the kind it already has.
  const triedThis = tried && tried.address === address.trim() && tried.prefix === prefix.trim() && !isProblem(tried.result) ? tried.result : null;
  const untouched = existing && address.trim() === (existing.listUrls[0] ?? '') && prefix.trim() === existing.linkPrefix;
  const kind = triedThis?.kind ?? (untouched ? existing.kind : null);

  // The names this site uses for its rooms: what the try found, and any already matched.
  const placeNames = [...new Set([
    ...(triedThis ? triedThis.places.map((p) => p.name.trim().toLowerCase()).filter(Boolean) : []),
    ...Object.keys(roomMap),
  ])];

  async function tryIt(withPrefix = prefix): Promise<void> {
    if (trying) return;
    const url = address.trim();
    if (!url) {
      setTried({ address: url, prefix: withPrefix.trim(), result: { problem: 'Give the address of the venue’s calendar page first.' } });
      return;
    }
    setTrying(true);
    setProblem('');
    try {
      const result = await previewSource(region.id, url, withPrefix.trim());
      setTried({ address: url, prefix: withPrefix.trim(), result });
    } catch (err) {
      setTried({ address: url, prefix: withPrefix.trim(), result: { problem: actionProblem(err) } });
    } finally {
      setTrying(false);
    }
  }

  async function addRoom(): Promise<void> {
    if (savingRoom) return;
    const position = parsePosition(room.position);
    if (!position) {
      setRoomProblem('Give the position as two numbers, latitude then longitude, for example 37.5617, -77.4693.');
      return;
    }
    setSavingRoom(true);
    setRoomProblem('');
    try {
      const key = await saveRoom(region.id, '', { name: room.name, address: room.address, city: room.city, state: room.state, ...position });
      setRooms(await listRooms(region.id));
      if (!defaultRoom) setDefaultRoom(key);
      setRoomNote(`${room.name.trim()} was added${defaultRoom ? '' : ' and chosen below'}.`);
      setRoom({ name: '', address: '', city: '', state: region.state, position: '' });
      setAdding(false);
    } catch (err) {
      setRoomProblem(actionProblem(err));
    } finally {
      setSavingRoom(false);
    }
  }

  async function save(): Promise<void> {
    if (!kind) {
      setProblem('Press Try it first, so the reader can tell whether it can read this address.');
      return;
    }
    setSaving(true);
    setProblem('');
    try {
      await saveSource(region.id, existing?.id ?? '', {
        kind,
        listUrls: [address.trim(), ...lines(more)],
        linkPrefix: kind === 'jsonld-pages' ? prefix.trim() : '',
        roomMap: Object.fromEntries(Object.entries(roomMap).filter(([, key]) => key)),
        defaultRoom,
      });
      const label = address.trim().replace(/^https?:\/\/(www\.)?/, '').split('/')[0];
      void navigate(sourcesPath, {
        state: { note: existing ? `${label} was changed. The change takes effect at the next read.` : `${label} was added on trial. It is read at the next run, within 12 hours; then see its shows here.` },
      });
    } catch (err) {
      setProblem(actionProblem(err));
      setSaving(false);
    }
  }

  const roomOptions = (rooms ?? []).map((r) => <option key={r.key} value={r.key}>{r.name}</option>);

  return (
    <form
      className="mt-2"
      noValidate
      onSubmit={(e) => { e.preventDefault(); void save(); }}
    >
      <p className="text-sm text-stub-muted">
        <Link to={sourcesPath} className="inline-flex min-h-6 items-center text-stub-text underline underline-offset-4">Back to the sources</Link>
      </p>

      <h3 className="mt-4 font-display text-xl font-extrabold text-stub-text">1. The venue’s calendar</h3>
      <div className="mt-2 space-y-4">
        <Field label="Address of the calendar page" hint="The page on the venue’s own website that lists its shows. It must begin with https://">
          {(props) => (
            <input {...props} type="url" inputMode="url" autoComplete="off" spellCheck={false} className={control} value={address} onChange={(e) => setAddress(e.target.value)} />
          )}
        </Field>
        <Field label="Where the show pages are (only if each show has its own page)" hint="The start of a show page’s address, for example https://venue.com/event/ . Leave it empty to begin with: Try it will suggest it.">
          {(props) => (
            <input {...props} type="url" inputMode="url" autoComplete="off" spellCheck={false} className={control} value={prefix} onChange={(e) => setPrefix(e.target.value)} />
          )}
        </Field>
        <div>
          <button type="button" aria-disabled={trying || undefined} onClick={() => { void tryIt(); }} className={plainButton}>
            {trying ? 'Reading…' : 'Try it'}
          </button>
          <p className="mt-1 text-sm text-stub-muted">Reads the page once and shows what it finds. Nothing is saved. You have 30 tries a day.</p>
          <p role="status" className="sr-only">{trying ? 'Reading the page. This can take up to half a minute.' : ''}</p>
        </div>
      </div>

      {tried && (
        <section className="mt-4 rounded-lg border-2 border-stub-border-light bg-stub-surface p-4">
          <h3 ref={foundHeading} tabIndex={-1} className="font-display text-xl font-extrabold text-stub-text">What the reader found</h3>
          <Found tried={tried} busy={trying} onUsePrefix={(chosen) => { setPrefix(chosen); void tryIt(chosen); }} />
        </section>
      )}

      <h3 className="mt-6 font-display text-xl font-extrabold text-stub-text">2. Its rooms</h3>
      <p className="mt-1 text-sm text-stub-muted">Every show belongs to a room: the place people go. A site for one room needs only the last choice below.</p>

      {roomNote && <p ref={roomNoteRef} tabIndex={-1} role="status" className="mt-2 text-sm font-semibold text-stub-text">{roomNote}</p>}

      {rooms === null ? (
        <p role="status" className="mt-2 text-stub-muted">Loading the rooms…</p>
      ) : (
        <div className="mt-2 space-y-4">
          {rooms.length === 0 && <p className="text-stub-text">This region has no rooms yet. Add the first one below.</p>}
          {rooms.length > 0 && placeNames.map((name) => (
            <Field key={name} label={`Room for shows the site lists at “${name}”`}>
              {(props) => (
                <select {...props} className={control} value={roomMap[name] ?? ''} onChange={(e) => setRoomMap((map) => ({ ...map, [name]: e.target.value }))}>
                  <option value="">Not matched</option>
                  {roomOptions}
                </select>
              )}
            </Field>
          ))}
          {rooms.length > 0 && (
            <Field label="Room for shows that name no room, or a name not matched above">
              {(props) => (
                <select {...props} className={control} value={defaultRoom} onChange={(e) => setDefaultRoom(e.target.value)}>
                  <option value="">None: leave those shows out</option>
                  {roomOptions}
                </select>
              )}
            </Field>
          )}

          <div>
            <Button variant="secondary" onClick={() => { setAdding((open) => !open); setRoomProblem(''); }}>
              <span aria-hidden="true">{adding ? '− ' : '+ '}</span>Add a room
              <span className="sr-only">{adding ? ' (form is open)' : ''}</span>
            </Button>
          </div>

          {adding && (
            <fieldset className="space-y-4 rounded-lg border-2 border-stub-border-light p-4">
              <legend className="px-1 font-semibold text-stub-text">A new room in {region.name}</legend>
              <Field label="Room name" hint="As the venue writes it, for example The Broadberry.">
                {(props) => <input {...props} type="text" autoComplete="off" className={control} value={room.name} onChange={(e) => setRoom({ ...room, name: e.target.value })} />}
              </Field>
              <Field label="Street address">
                {(props) => <input {...props} type="text" autoComplete="off" className={control} value={room.address} onChange={(e) => setRoom({ ...room, address: e.target.value })} />}
              </Field>
              <Field label="City">
                {(props) => <input {...props} type="text" autoComplete="off" className={control} value={room.city} onChange={(e) => setRoom({ ...room, city: e.target.value })} />}
              </Field>
              <Field label="State" hint="Two letters, for example VA.">
                {(props) => <input {...props} type="text" autoComplete="off" maxLength={2} className={`${control} max-w-24 uppercase`} value={room.state} onChange={(e) => setRoom({ ...room, state: e.target.value })} />}
              </Field>
              <Field
                label="Position on the map"
                hint="Latitude, then longitude, for example 37.5617, -77.4693. In Google Maps, right-click the venue (or press and hold it on a phone) and the two numbers are shown to copy."
              >
                {(props) => <input {...props} type="text" inputMode="text" autoComplete="off" className={control} value={room.position} onChange={(e) => setRoom({ ...room, position: e.target.value })} />}
              </Field>
              {roomProblem && <p role="alert" className="font-semibold text-stub-coral">{roomProblem}</p>}
              <button type="button" aria-disabled={savingRoom || undefined} onClick={() => { void addRoom(); }} className={plainButton}>
                {savingRoom ? 'Adding…' : 'Add this room'}
              </button>
            </fieldset>
          )}
        </div>
      )}

      <h3 className="mt-6 font-display text-xl font-extrabold text-stub-text">3. {existing ? 'Save the change' : 'Save it on trial'}</h3>
      {!existing && (
        <p className="mt-1 text-sm text-stub-muted">On trial, the site is read every 12 hours and only admins see its shows. The owner makes it live.</p>
      )}
      {existing && (
        <Field label="More calendar pages on the same site (optional)" hint="One address on each line, up to three more. They are read the same way as the first.">
          {(props) => <textarea {...props} rows={3} spellCheck={false} className={`${control} mt-2`} value={more} onChange={(e) => setMore(e.target.value)} />}
        </Field>
      )}
      {!kind && <p className="mt-2 text-sm text-stub-text">Press Try it above before saving{tried && !trying ? ': the address has changed, or the reader could not read it' : ''}.</p>}
      {problem && <p ref={problemRef} tabIndex={-1} role="alert" className="mt-2 font-semibold text-stub-coral">{problem}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="submit" loading={saving}>{existing ? 'Save the change' : 'Save on trial'}</Button>
        <Link to={sourcesPath} className="inline-flex min-h-11 items-center justify-center rounded-md border-2 border-stub-text px-4 text-sm font-semibold text-stub-text hover:bg-stub-surface-hover">Cancel</Link>
      </div>
    </form>
  );
}

function Loader({ region, admin }: { region: Region; admin: AdminRecord }): React.JSX.Element {
  const { sourceId } = useParams<{ sourceId?: string }>();
  const [loaded, setLoaded] = useState<{ id: string; source: SourceInfo | null } | null>(null);

  useEffect(() => {
    if (!sourceId) return;
    let cancelled = false;
    getSource(region.id, sourceId)
      .then((source) => { if (!cancelled) setLoaded({ id: sourceId, source }); })
      .catch(() => { if (!cancelled) setLoaded({ id: sourceId, source: null }); });
    return () => { cancelled = true; };
  }, [region.id, sourceId]);

  if (!region.editable) {
    return <p className="mt-3 text-stub-text">This region’s venue sites are still kept in the app’s code. They can be changed here once they have been moved over.</p>;
  }
  if (!sourceId) return <SourceForm region={region} admin={admin} existing={null} />;
  const known = loaded && loaded.id === sourceId ? loaded : null;
  if (!known) return <p role="status" className="mt-4 text-stub-muted">Loading the source…</p>;
  if (!known.source || known.source.managedIn !== 'database' || known.source.kind === 'reveler') return <NotFound />;
  if (known.source.status === 'live' && admin.role !== 'owner') {
    return (
      <p className="mt-3 text-stub-text">
        {known.source.label} is live, so only the owner can change it. You can pause it from{' '}
        <Link to={`/admin/${encodeURIComponent(region.id)}/sources`} className="inline-flex min-h-6 items-center underline underline-offset-4">the sources page</Link>.
      </p>
    );
  }
  return <SourceForm key={known.source.id} region={region} admin={admin} existing={known.source} />;
}

/** Add a venue's website as a source, or change one: try the address, name its rooms, save. */
export function SourceFormPage(): React.JSX.Element {
  const { sourceId } = useParams<{ sourceId?: string }>();
  return (
    <RegionFrame active="sources" pageTitle={sourceId ? 'change a source' : 'add a source'} heading={sourceId ? 'Change a source' : 'Add a source'}>
      {(region, admin) => <Loader region={region} admin={admin} />}
    </RegionFrame>
  );
}
