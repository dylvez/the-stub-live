import { useEffect, useId, useRef, type ReactNode } from 'react';

interface ModalDialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * A small modal built on the native <dialog>: focus stays inside while it is open, Escape
 * closes it, and focus returns to the control that opened it.
 */
export function ModalDialog({ open, title, onClose, children }: ModalDialogProps): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog ref={ref} className="sb-dialog" aria-labelledby={titleId} onClose={onClose}>
      {open && (
        <div className="p-5">
          <h2 id={titleId} className="font-display text-2xl font-extrabold uppercase text-stub-text">{title}</h2>
          {children}
        </div>
      )}
    </dialog>
  );
}
