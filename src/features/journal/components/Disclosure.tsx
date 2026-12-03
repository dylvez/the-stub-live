import { useId, useState, type ReactNode } from 'react';

interface DisclosureProps {
  title: string;
  /** Small text beside the title, such as "15 songs". */
  detail?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

/**
 * A section of the show page that opens and closes. The heading holds a real button with
 * aria-expanded, and the body is a region named by that heading.
 */
export function Disclosure({ title, detail, defaultOpen = true, children }: DisclosureProps): React.JSX.Element {
  const id = useId();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="mt-4 rounded-lg border border-stub-border bg-stub-surface">
      <h2 className="m-0">
        <button
          type="button"
          id={`${id}-button`}
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-4 py-2 text-left"
        >
          <span className="font-mono text-sm font-semibold uppercase tracking-wider text-stub-text">
            {title}
            {detail && <span className="font-normal normal-case tracking-normal text-stub-muted">{`  ${detail}`}</span>}
          </span>
          <span aria-hidden="true" className="text-stub-muted">{open ? '−' : '+'}</span>
        </button>
      </h2>
      <div id={`${id}-panel`} role="region" aria-labelledby={`${id}-button`} hidden={!open} className="px-4 pb-4">
        {children}
      </div>
    </section>
  );
}
