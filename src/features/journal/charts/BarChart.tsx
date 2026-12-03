import type { Ranked } from '../lib/stats';
import { plural } from '../lib/format';
import { Readout } from './ChartFrame';
import { useMarks } from './useMarks';
import { useWidth } from './useWidth';

interface BarChartProps {
  rows: Ranked[];
  unit: string;
  unitPlural?: string;
  labelledBy: string;
  describedBy: string;
}

/** A bar with rounded right-hand corners. */
function barPath(x: number, y: number, w: number, h: number): string {
  if (w <= 0) return '';
  const r = Math.min(4, h / 2, w);
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}

/** Horizontal bars, biggest first: a ranked list. */
export function BarChart({ rows, unit, unitPlural, labelledBy, describedBy }: BarChartProps): React.JSX.Element {
  const [ref, measured] = useWidth<HTMLDivElement>();
  const { shown, markProps } = useMarks(rows.length, 'y');
  const W = Math.max(260, measured);
  const rowHeight = 30;
  const barHeight = 16;
  const T = 4;
  const labelWidth = Math.min(190, Math.max(110, W * 0.36));
  const R = 34;
  const H = T + rows.length * rowHeight + 4;
  const max = Math.max(1, ...rows.map((r) => r.count));
  const x = (v: number): number => labelWidth + (W - labelWidth - R) * (v / max);
  const maxChars = Math.max(10, Math.floor((labelWidth - 12) / 7.3));
  const name = (row: Ranked): string => `${row.label}: ${plural(row.count, unit, unitPlural)}`;

  return (
    <div ref={ref}>
      {measured > 0 && (
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="group" aria-labelledby={labelledBy} aria-describedby={describedBy} className="sb-chart block max-w-full font-mono text-xs">
          <line x1={labelWidth} x2={labelWidth} y1={T} y2={H - 4} className="text-stub-border-light" stroke="currentColor" />
          {rows.map((row, i) => {
            const top = T + i * rowHeight;
            const short = row.label.length > maxChars ? `${row.label.slice(0, maxChars - 1)}…` : row.label;
            return (
              <g key={row.label}>
                <g {...markProps(i)} aria-label={name(row)}>
                  <rect x={0} y={top} width={W} height={rowHeight} fill="transparent" />
                  {/* The "Other" row is drawn as an outline, so it reads as a different kind of
                      row without relying on a paler colour. */}
                  <path
                    d={barPath(labelWidth, top + (rowHeight - barHeight) / 2, x(row.count) - labelWidth, barHeight)}
                    className="text-stub-violet"
                    fill={row.other ? 'none' : 'currentColor'}
                    stroke="currentColor"
                    strokeWidth={row.other ? 2 : 0}
                  />
                </g>
                <text x={labelWidth - 8} y={top + rowHeight / 2 + 4} textAnchor="end" className="text-stub-text" fill="currentColor">{short}</text>
                <text x={x(row.count) + 6} y={top + rowHeight / 2 + 4} className="text-stub-text font-semibold" fill="currentColor">{row.count}</text>
              </g>
            );
          })}
        </svg>
      )}
      <Readout text={shown === null || !rows[shown] ? null : name(rows[shown])} />
    </div>
  );
}
