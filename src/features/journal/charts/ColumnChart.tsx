import { plural } from '../lib/format';
import { Readout } from './ChartFrame';
import { useMarks } from './useMarks';
import { useWidth } from './useWidth';

export interface Column {
  /** Short label under the column, such as "M". */
  label: string;
  /** Full name, such as "March 2024". */
  long: string;
  value: number;
  /** Always draw this column's label, even when labels are thinned out. */
  tick?: boolean;
  /** A second line under the label, such as the year. */
  tick2?: string;
}

interface ColumnChartProps {
  data: Column[];
  /** What is being counted, singular: "show". */
  unit: string;
  unitPlural?: string;
  /** Mark the tallest column and print its value. */
  highlightMax?: boolean;
  /** Label every nth column. Worked out from the width when left out. */
  every?: number;
  labelledBy: string;
  describedBy: string;
}

function niceMax(max: number): number {
  if (max <= 5) return Math.max(1, max);
  const step = max <= 10 ? 2 : max <= 25 ? 5 : max <= 50 ? 10 : 20;
  return Math.ceil(max / step) * step;
}

function ticksFor(max: number): number[] {
  const step = max <= 5 ? 1 : max <= 10 ? 2 : max <= 25 ? 5 : max <= 50 ? 10 : 20;
  const ticks: number[] = [];
  for (let v = 0; v <= max; v += step) ticks.push(v);
  return ticks;
}

/** A column with rounded top corners. */
function columnPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** Vertical columns: counts over time, or over a few fixed groups. */
export function ColumnChart({ data, unit, unitPlural, highlightMax = false, every, labelledBy, describedBy }: ColumnChartProps): React.JSX.Element {
  const [ref, measured] = useWidth<HTMLDivElement>();
  const { shown, markProps } = useMarks(data.length, 'x');
  const W = Math.max(260, measured);
  const H = 220;
  const L = 30;
  const R = 8;
  const T = 18;
  const B = 34;
  const max = niceMax(Math.max(1, ...data.map((d) => d.value)));
  const band = (W - L - R) / Math.max(1, data.length);
  const barWidth = Math.min(24, Math.max(3, band * 0.62));
  const y = (v: number): number => T + (H - T - B) * (1 - v / max);
  const labelEvery = every ?? Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor((W - L) / 44))));
  const top = highlightMax ? data.reduce((best, d, i, all) => (d.value > all[best].value ? i : best), 0) : -1;
  const name = (d: Column): string => `${d.long}: ${plural(d.value, unit, unitPlural)}`;

  return (
    <div ref={ref}>
      {measured > 0 && (
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="group" aria-labelledby={labelledBy} aria-describedby={describedBy} className="sb-chart block max-w-full font-mono text-xs">
          {ticksFor(max).map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="text-stub-border" stroke="currentColor" />
              <text x={L - 6} y={y(t) + 4} textAnchor="end" className="text-stub-muted" fill="currentColor">{t}</text>
            </g>
          ))}
          <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} className="text-stub-border-light" stroke="currentColor" />
          {data.map((d, i) => {
            const cx = L + band * i + band / 2;
            const isTop = i === top && d.value > 0;
            return (
              <g key={d.long}>
                <g {...markProps(i)} aria-label={name(d)}>
                  <rect x={L + band * i} y={T} width={band} height={H - T - B} fill="transparent" />
                  <path d={columnPath(cx - barWidth / 2, y(d.value), barWidth, y(0) - y(d.value))} className={isTop ? 'text-stub-amber' : 'text-stub-violet'} fill="currentColor" />
                </g>
                {(i % labelEvery === 0 || d.tick) && (
                  <text x={cx} y={H - B + 16} textAnchor="middle" className="text-stub-muted" fill="currentColor">{d.label}</text>
                )}
                {d.tick2 && <text x={cx} y={H - B + 30} textAnchor="middle" className="text-stub-text" fill="currentColor">{d.tick2}</text>}
                {isTop && <text x={cx} y={y(d.value) - 6} textAnchor="middle" className="text-stub-text font-semibold" fill="currentColor">{d.value}</text>}
              </g>
            );
          })}
        </svg>
      )}
      <Readout text={shown === null || !data[shown] ? null : name(data[shown])} />
    </div>
  );
}
