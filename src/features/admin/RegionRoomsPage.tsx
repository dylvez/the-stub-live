import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button, Modal } from '@/components/ui';
import { listRooms } from '@/services/firebase/admin';
import { actionProblem, removeRoomPicture, setRoomPicture } from '@/services/firebase/adminActions';
import { ALLOWED_TYPES, prepareVenuePicture } from '@/services/firebase/storage';
import type { Region, Room } from '@/types/admin';
import { venueFallbackImage } from '@/utils/artistImage';
import { RegionFrame } from './RegionFrame';
import { Field, control } from './Field';

const plainButton = 'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border-2 border-stub-text bg-transparent px-4 text-sm font-semibold text-stub-text hover:bg-stub-surface-hover aria-disabled:cursor-not-allowed aria-disabled:opacity-50';

interface PictureFormProps {
  region: Region;
  room: Room;
  onDone: (message: string) => void;
  onCancel: () => void;
}

/** Choose a picture for a room, say whose it is, and save it. */
function PictureForm({ region, room, onDone, onCancel }: PictureFormProps): React.JSX.Element {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [credit, setCredit] = useState(room.image?.credit ?? '');
  const [sourceUrl, setSourceUrl] = useState(room.image?.sourceUrl ?? '');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const problemRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => { if (problem) problemRef.current?.focus(); }, [problem]);
  // The preview is a temporary address made by the browser; let it go when it changes.
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function choose(chosen: File | null): void {
    setProblem('');
    setFile(chosen);
    setPreview(chosen ? URL.createObjectURL(chosen) : '');
  }

  async function save(): Promise<void> {
    if (saving) return;
    if (!file) { setProblem('Choose a picture first.'); return; }
    if (!(ALLOWED_TYPES as readonly string[]).includes(file.type)) { setProblem('That file is not a JPEG, PNG or WebP picture.'); return; }
    if (!credit.trim()) { setProblem('Say whose picture it is: who took it, or who gave it to you.'); return; }
    setSaving(true);
    setProblem('');
    try {
      const picture = await prepareVenuePicture(file);
      await setRoomPicture(region.id, room.key, { data: picture.data, credit: credit.trim(), sourceUrl: sourceUrl.trim() });
      onDone(`${room.name} has its picture. It is on the room's cards and its page now.`);
    } catch (err) {
      const code = (err as { code?: string } | null)?.code ?? '';
      setProblem(code.startsWith('functions/') ? actionProblem(err) : 'That picture could not be read. Try a different file.');
      setSaving(false);
    }
  }

  return (
    <form className="mt-3 space-y-4 rounded-lg border-2 border-stub-border-light p-4" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Field label={`Picture for ${room.name}`} hint="A JPEG, PNG or WebP file. It is shown wide and short on cards, so a wide picture of the room or its front works best. It is made smaller before it is sent.">
        {(props) => (
          <input
            {...props}
            type="file"
            accept={ALLOWED_TYPES.join(',')}
            className="block min-h-11 w-full text-sm text-stub-text file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-md file:border-2 file:border-solid file:border-stub-text file:bg-transparent file:px-4 file:text-sm file:font-semibold file:text-stub-text"
            onChange={(e) => choose(e.target.files?.[0] ?? null)}
          />
        )}
      </Field>
      {preview && (
        <figure>
          <img src={preview} alt={`The picture chosen for ${room.name}, as it will be cut for a card`} className="h-24 w-[200px] max-w-full rounded-md border border-stub-border object-cover" />
          <figcaption className="mt-1 text-xs text-stub-muted">How it will look on a card.</figcaption>
        </figure>
      )}
      <Field label="Whose picture is it?" hint="Who took it, or who gave it to you: for example the venue’s name, or your own. It is shown on the venue’s page.">
        {(props) => <input {...props} type="text" autoComplete="off" maxLength={120} className={control} value={credit} onChange={(e) => setCredit(e.target.value)} />}
      </Field>
      <Field label="Where it came from (optional)" hint="A web address, if the picture came from a web page.">
        {(props) => <input {...props} type="url" inputMode="url" autoComplete="off" spellCheck={false} className={control} value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} />}
      </Field>
      {problem && <p ref={problemRef} tabIndex={-1} role="alert" className="font-semibold text-stub-coral">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" aria-disabled={saving || undefined} className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border-2 border-stub-amber bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim aria-disabled:cursor-not-allowed aria-disabled:opacity-50">
          {saving ? 'Saving…' : 'Save the picture'}
        </button>
        <button type="button" className={plainButton} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function RoomBlock({ region, room, onChanged, onRemove }: { region: Region; room: Room; onChanged: (message: string) => void; onRemove: (room: Room, opener: HTMLElement) => void }): React.JSX.Element {
  const headingId = useId();
  const [open, setOpen] = useState(false);
  return (
    <article aria-labelledby={headingId} className="rounded-lg border-2 border-stub-border-light bg-stub-surface p-4">
      <h3 id={headingId} className="break-words font-display text-xl font-extrabold text-stub-text">{room.name}</h3>
      <p className="mt-0.5 break-words text-sm text-stub-muted">{[room.address, room.city, room.state].filter(Boolean).join(', ')}</p>

      <div className="mt-3 flex flex-wrap items-start gap-3">
        {/* Decorative: the words beside it say whether this is the room's own picture. */}
        <img src={room.image?.url || venueFallbackImage(room.name)} alt="" className="h-24 w-[200px] max-w-full rounded-md border border-stub-border object-cover" />
        <p className="min-w-40 flex-1 text-sm text-stub-text">
          {room.image
            ? <>Its own picture. <span className="text-stub-muted">Credit: {room.image.credit || 'none given'}.</span></>
            : 'No picture of its own. Its cards and its page use one of the app’s prints.'}
        </p>
      </div>

      {region.editable && !open && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={plainButton} onClick={() => setOpen(true)}>
            {room.image ? 'Change the picture' : 'Add a picture'}<span className="sr-only"> for {room.name}</span>
          </button>
          {room.image && (
            <Button variant="danger" onClick={(e) => onRemove(room, e.currentTarget)}>
              Remove the picture<span className="sr-only"> of {room.name}</span>
            </Button>
          )}
        </div>
      )}
      {open && (
        <PictureForm
          region={region}
          room={room}
          onCancel={() => setOpen(false)}
          onDone={(message) => { setOpen(false); onChanged(message); }}
        />
      )}
    </article>
  );
}

function Rooms({ region }: { region: Region }): React.JSX.Element {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const [removing, setRemoving] = useState<Room | null>(null);
  const [busy, setBusy] = useState(false);
  const noteRef = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      setRooms(await listRooms(region.id));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [region.id]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (note) noteRef.current?.focus(); }, [note]);

  async function remove(room: Room): Promise<void> {
    setBusy(true);
    try {
      await removeRoomPicture(region.id, room.key);
      await load();
      setNote({ text: `${room.name}’s picture was removed. Its cards use one of the app’s prints again.`, bad: false });
    } catch (err) {
      setNote({ text: actionProblem(err), bad: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="mt-1 text-sm text-stub-muted">
        A room is a place people go to see a show. Give a room its own picture and it is used on the room’s cards and at the top of its page, in place of one of the app’s prints.
      </p>

      {note && (
        <p ref={noteRef} tabIndex={-1} role={note.bad ? 'alert' : 'status'} className={`mt-3 rounded-lg border-2 p-3 text-sm font-semibold ${note.bad ? 'border-stub-coral text-stub-coral' : 'border-stub-border-light text-stub-text'}`}>
          {note.text}
        </p>
      )}

      {!region.editable && (
        <p className="mt-3 rounded-lg border-2 border-stub-border-light p-3 text-sm text-stub-text">
          This region’s rooms are still kept in the app’s code, so they are not listed here yet. They can be given pictures once its venue sites have been moved over.
        </p>
      )}

      {failed ? (
        <p role="alert" className="mt-4 text-stub-coral">The rooms could not be loaded. Check your connection and reload the page.</p>
      ) : rooms === null ? (
        <p role="status" className="mt-4 text-stub-muted">Loading the rooms…</p>
      ) : rooms.length === 0 ? (
        region.editable && <p className="mt-4 text-stub-muted">No rooms yet. A room is added when a source is added.</p>
      ) : (
        <div className="mt-4 space-y-4">
          {rooms.map((room) => (
            <RoomBlock
              key={room.key}
              region={region}
              room={room}
              onChanged={(message) => { void load().then(() => setNote({ text: message, bad: false })); }}
              onRemove={(r, button) => { opener.current = button; setRemoving(r); }}
            />
          ))}
        </div>
      )}

      <Modal isOpen={removing !== null} onClose={() => setRemoving(null)} title="Remove this picture?">
        {removing && (
          <>
            <p className="text-stub-text">
              Remove the picture of <strong>{removing.name}</strong>? Its cards and its page go back to one of the app’s prints, and the file is deleted. You can add a picture again later.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="danger" disabled={busy} onClick={() => { const room = removing; setRemoving(null); void remove(room); }}>
                Remove the picture
              </Button>
              <Button variant="secondary" onClick={() => setRemoving(null)}>Keep it</Button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}

/** A region's rooms, and the picture each one is shown with. */
export function RegionRoomsPage(): React.JSX.Element {
  return (
    <RegionFrame active="rooms" pageTitle="rooms" heading="Rooms: the places, and their pictures">
      {(region) => <Rooms key={region.id} region={region} />}
    </RegionFrame>
  );
}
