import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

/**
 * A pop-up on the native <dialog>: focus stays inside while it is open, Escape closes it,
 * clicking outside closes it, and focus goes back to whatever opened it. Screen readers hear
 * it as a dialog named by its title.
 */
export function Modal({ isOpen, onClose, title, children }: ModalProps): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  return (
    <dialog
      ref={ref}
      className="sb-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      // A click on the dialog itself, not its contents, is a click on the backdrop.
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      {isOpen && (
        <>
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-stub-border">
            <h2 id={titleId} className="uppercase text-lg font-display font-extrabold text-stub-text">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-stub-muted hover:text-stub-text hover:bg-stub-surface-hover transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
          <div className="p-5">{children}</div>
        </>
      )}
    </dialog>
  );
}
