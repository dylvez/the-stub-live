import { useId, type ReactNode } from 'react';

export const control = 'min-h-11 w-full rounded-lg border border-stub-border-light bg-stub-surface px-3 py-2 text-base text-stub-text';
const labelClass = 'mb-1 block text-sm font-semibold text-stub-text';

interface FieldProps {
  label: string;
  /** Help shown under the label and read with the field. */
  hint?: ReactNode;
  /** What is wrong with what was typed, shown under the field and read with it. */
  error?: string;
  /** Renders the control; spread the given props onto it. */
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode;
}

/** A labelled form control, with its hint and its error tied to it for screen readers. */
export function Field({ label, hint, error, children }: FieldProps): React.JSX.Element {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : '', error ? errorId : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      {hint && <p id={hintId} className="mb-1.5 text-sm text-stub-muted">{hint}</p>}
      {children({ id, 'aria-describedby': describedBy, ...(error ? { 'aria-invalid': true as const } : {}) })}
      {error && <p id={errorId} className="mt-1 text-sm font-semibold text-stub-coral">{error}</p>}
    </div>
  );
}
