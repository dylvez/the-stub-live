import { useId, type ReactNode } from 'react';

interface ChartFrameProps {
  title: string;
  /** One or two plain sentences saying what the chart shows. */
  description: string;
  /** Spans both columns on a wide screen. */
  wide?: boolean;
  /** The same data as a table: column headings, then rows. Left out when there is no chart. */
  table?: { columns: [string, string]; rows: [string, string | number][] };
  /** Gets the ids of the title and description, to name the chart with. */
  children: (ids: { labelledBy: string; describedBy: string }) => ReactNode;
}

/** A titled card holding one chart and, under it, the same numbers as a table. */
export function ChartFrame({ title, description, wide = false, table, children }: ChartFrameProps): React.JSX.Element {
  const id = useId();
  const labelledBy = `${id}-title`;
  const describedBy = `${id}-description`;
  return (
    <section aria-labelledby={labelledBy} className={`min-w-0 rounded-lg border-2 border-stub-text bg-stub-surface p-4 ${wide ? 'md:col-span-2' : ''}`}>
      <h2 id={labelledBy} className="font-display text-2xl font-extrabold uppercase text-stub-text">{title}</h2>
      <p id={describedBy} className="mt-1 text-sm text-stub-muted">{description}</p>
      <div className="mt-3">{children({ labelledBy, describedBy })}</div>
      {table && (
        <details className="mt-2">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-stub-amber underline underline-offset-4">
            Show as a table
          </summary>
          <table className="mt-1 w-full border-collapse text-left text-sm">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="border-b-2 border-stub-text">
                <th scope="col" className="py-1 pr-2 font-mono text-xs uppercase tracking-wider text-stub-muted">{table.columns[0]}</th>
                <th scope="col" className="py-1 text-right font-mono text-xs uppercase tracking-wider text-stub-muted">{table.columns[1]}</th>
              </tr>
            </thead>
            <tbody>
              {table.rows.map(([label, value]) => (
                <tr key={label} className="border-b border-stub-border last:border-b-0">
                  <th scope="row" className="py-1 pr-2 font-normal text-stub-text">{label}</th>
                  <td className="py-1 text-right font-mono text-stub-text">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}

/** The line under a chart that repeats, in text, the mark being pointed at or focused. */
export function Readout({ text }: { text: string | null }): React.JSX.Element {
  return (
    <p aria-hidden="true" className="mt-1 min-h-6 font-mono text-sm text-stub-text">
      {text ?? <span className="text-stub-muted">Point at a mark, or use the arrow keys, to read it.</span>}
    </p>
  );
}
