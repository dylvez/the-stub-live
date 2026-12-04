import { useId, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { GoogleAuthProvider, reauthenticateWithPopup } from 'firebase/auth';
import { auth, functions } from '@/services/firebase/config';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/contexts/AuthContext';

const deleteMyAccount = httpsCallable<{ confirm: string }, { deleted: boolean }>(functions, 'deleteMyAccount');
const CONFIRM_WORD = 'DELETE';
/** Read once by the home page after the reload that sign-out does. */
export const DELETED_NOTICE_KEY = 'stub:notice';

function codeOf(err: unknown): string {
  return typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : '';
}

/** "Delete my account": explains what goes, asks for the word, then deletes for good. */
export function DeleteAccountPanel(): React.JSX.Element {
  const { signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const inputId = useId();
  const hintId = useId();
  const ready = typed.trim() === CONFIRM_WORD;

  function close(): void {
    if (busy) return;
    setOpen(false);
    setTyped('');
    setMessage('');
  }

  async function confirmDelete(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setMessage('Deleting your account…');
    try {
      try {
        await deleteMyAccount({ confirm: CONFIRM_WORD });
      } catch (err) {
        // The server asks for a fresh sign-in when the last one is more than ten minutes old.
        if (codeOf(err) !== 'functions/failed-precondition' || !auth.currentUser) throw err;
        setMessage('To confirm it is you, sign in again in the window that opens.');
        await reauthenticateWithPopup(auth.currentUser, new GoogleAuthProvider());
        setMessage('Deleting your account…');
        await deleteMyAccount({ confirm: CONFIRM_WORD });
      }
      try {
        sessionStorage.setItem(DELETED_NOTICE_KEY, 'Your account and everything in it have been deleted.');
      } catch { /* storage blocked: the home page just will not say so */ }
      await signOut();
    } catch (err) {
      const code = codeOf(err);
      setMessage(code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request'
        ? 'Nothing was deleted: the sign-in window was closed.'
        : code === 'auth/popup-blocked'
          ? 'Nothing was deleted: your browser blocked the sign-in window. Allow pop-ups for this site and try again.'
          : 'Deleting did not finish. Check your connection and try again; anything already deleted stays deleted.');
      setBusy(false);
    }
  }

  return (
    <div className="mt-6">
      <p className="text-sm text-stub-text mb-2">
        Delete your account and everything in it. This cannot be undone.
      </p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="inline-flex min-h-11 items-center rounded-full border border-stub-coral px-4 font-semibold text-stub-coral hover:bg-stub-coral/10"
      >
        Delete my account…
      </button>

      <Modal isOpen={open} onClose={close} title="Delete your account?">
        <form onSubmit={(e) => void confirmDelete(e)} className="space-y-4 text-sm text-stub-text">
          <p>This deletes, for good:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>every show in your Showbook, with its setlist, notes and ratings</li>
            <li>every photo you uploaded</li>
            <li>your profile, playlists and settings</li>
            <li>your comments and reactions on other people's shows</li>
            <li>your sign-in to The Stub Live</li>
          </ul>
          <p>
            <strong className="font-semibold">It cannot be undone.</strong> To keep a copy, close this and use
            "Download my shows" and "Download photos" first.
          </p>
          <div>
            <label htmlFor={inputId} className="block font-semibold mb-1">Type {CONFIRM_WORD} to confirm</label>
            <input
              id={inputId}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              aria-describedby={hintId}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              disabled={busy}
              className="w-full min-h-11 rounded-lg border border-stub-border-light bg-stub-bg px-3 text-base text-stub-text"
            />
            <p id={hintId} className="mt-1 text-stub-muted">In capital letters.</p>
          </div>
          <p role="status" className="min-h-5">{message}</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              aria-disabled={!ready || busy}
              className={`inline-flex min-h-11 items-center rounded-full px-5 font-semibold
                ${ready && !busy ? 'bg-stub-coral text-stub-bg' : 'border border-stub-border-light text-stub-muted cursor-not-allowed'}`}
            >
              {busy ? 'Deleting…' : 'Delete my account'}
            </button>
            <button
              type="button"
              onClick={close}
              disabled={busy}
              className="inline-flex min-h-11 items-center rounded-full border border-stub-border-light px-5 font-semibold"
            >
              Keep my account
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
