import type { CityCount, Home } from '../lib/stats';
import { plural } from '../lib/format';
import { Readout } from './ChartFrame';
import { useMarks } from './useMarks';
import { useWidth } from './useWidth';

interface CityMapProps {
  /** Cities to draw: those with a position that are not too far from home. */
  cities: CityCount[];
  home: Home | null;
  labelledBy: string;
  describedBy: string;
}

type Point = [number, number];

/**
 * A plain map of where the shows were: a dot per city, sized by the number of shows, with a
 * line from home to each. There is no base map; the grid lines are whole degrees.
 */
export function CityMap({ cities, home, labelledBy, describedBy }: CityMapProps): React.JSX.Element {
  const [ref, measured] = useWidth<HTMLDivElement>();
  const placed = cities.filter((c): c is CityCount & { geo: { lat: number; lng: number } } => !!c.geo);
  const { shown, markProps } = useMarks(placed.length, 'x');
  const W = Math.max(260, measured);

  const points = placed.map((c) => c.geo).concat(home ? [{ lat: home.lat, lng: home.lng }] : []);
  const minLat = Math.min(...points.map((p) => p.lat)) - 0.6;
  const maxLat = Math.max(...points.map((p) => p.lat)) + 0.6;
  const minLng = Math.min(...points.map((p) => p.lng)) - 0.9;
  const maxLng = Math.max(...points.map((p) => p.lng)) + 1.6;
  // One degree of longitude is narrower than one of latitude, by the cosine of the latitude.
  const squeeze = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const H = Math.max(260, Math.min(460, W * ((maxLat - minLat) / ((maxLng - minLng) * squeeze))));
  const scale = Math.min(W / ((maxLng - minLng) * squeeze), H / (maxLat - minLat));
  const offsetX = (W - (maxLng - minLng) * squeeze * scale) / 2;
  const offsetY = (H - (maxLat - minLat) * scale) / 2;
  const project = (p: { lat: number; lng: number }): Point => [offsetX + (p.lng - minLng) * squeeze * scale, offsetY + (maxLat - p.lat) * scale];

  const most = Math.max(1, ...placed.map((c) => c.count));
  const radius = (count: number): number => Math.max(5, 30 * Math.sqrt(count / most));
  const homePoint = home ? project(home) : null;
  const name = (c: CityCount): string => `${c.label}${c.home ? ' (home)' : ''}: ${plural(c.count, 'show')}`;

  // Labels sit beside their dot, biggest cities first. A label that would cover another label
  // or another city's dot tries a few places; if none is free it is left off, and the dot can
  // still be read by pointing at it, with the arrow keys, or in the table.
  interface Box { left: number; right: number; top: number; bottom: number }
  const overlaps = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const dots = placed.map((city) => {
    const [cx, cy] = project(city.geo);
    const r = radius(city.count);
    return { label: city.label, box: { left: cx - r, right: cx + r, top: cy - r, bottom: cy + r } };
  });
  const labels: { key: string; text: string; x: number; y: number; anchor: 'start' | 'end'; box: Box }[] = [];
  for (const city of placed) {
    const [cx, cy] = project(city.geo);
    const r = radius(city.count);
    const text = `${city.label.split(',')[0]} ${city.count}`;
    const width = text.length * 7.3;
    const spots: { x: number; y: number; anchor: 'start' | 'end' }[] = [
      { x: cx + r + 6, y: cy + 4, anchor: 'start' },
      { x: cx - r - 6, y: cy + 4, anchor: 'end' },
      { x: cx + r + 4, y: cy - r + 2, anchor: 'start' },
      { x: cx + r + 4, y: cy + r + 10, anchor: 'start' },
      { x: cx - r - 4, y: cy - r + 2, anchor: 'end' },
      { x: cx - r - 4, y: cy + r + 10, anchor: 'end' },
    ];
    for (const spot of spots) {
      const left = spot.anchor === 'end' ? spot.x - width : spot.x;
      const box: Box = { left, right: left + width, top: spot.y - 11, bottom: spot.y + 3 };
      if (box.left < 0 || box.right > W || box.top < 0 || box.bottom > H) continue;
      if (labels.some((l) => overlaps(l.box, box))) continue;
      if (dots.some((d) => d.label !== city.label && overlaps(d.box, box))) continue;
      labels.push({ key: city.label, text, ...spot, box });
      break;
    }
  }
  const unlabelled = placed.length - labels.length;

  const latLines: number[] = [];
  for (let lat = Math.ceil(minLat); lat <= maxLat; lat++) latLines.push(lat);
  const lngLines: number[] = [];
  for (let lng = Math.ceil(minLng); lng <= maxLng; lng++) lngLines.push(lng);

  return (
    <div ref={ref}>
      {measured > 0 && placed.length > 0 && (
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="group" aria-labelledby={labelledBy} aria-describedby={describedBy} className="sb-chart block max-w-full font-mono text-xs">
          <g className="text-stub-border" stroke="currentColor">
            {latLines.map((lat) => { const a = project({ lat, lng: minLng }); const b = project({ lat, lng: maxLng }); return <line key={`lat${lat}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />; })}
            {lngLines.map((lng) => { const a = project({ lat: minLat, lng }); const b = project({ lat: maxLat, lng }); return <line key={`lng${lng}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />; })}
          </g>
          {homePoint && placed.filter((c) => !c.home).map((city) => {
            const [px, py] = project(city.geo);
            return (
              <path
                key={`route-${city.label}`}
                d={`M${homePoint[0]},${homePoint[1]} Q${(homePoint[0] + px) / 2},${Math.min(homePoint[1], py) - 30} ${px},${py}`}
                className="text-stub-border-light"
                fill="none"
                stroke="currentColor"
                strokeDasharray="4 4"
              />
            );
          })}
          {placed.map((city, i) => {
            const [cx, cy] = project(city.geo);
            const r = radius(city.count);
            return (
              <g key={city.label} {...markProps(i)} aria-label={name(city)}>
                <circle cx={cx} cy={cy} r={Math.max(14, r + 4)} fill="transparent" />
                <circle cx={cx} cy={cy} r={r} className={city.home ? 'text-stub-amber' : 'text-stub-violet'} fill="currentColor" fillOpacity={0.85} stroke="currentColor" strokeWidth={2} />
              </g>
            );
          })}
          {labels.map((label) => (
            <text key={label.key} x={label.x} y={label.y} textAnchor={label.anchor} className="text-stub-text font-semibold" fill="currentColor" stroke="var(--color-stub-surface)" strokeWidth={3} paintOrder="stroke">
              {label.text}
            </text>
          ))}
        </svg>
      )}
      {placed.length === 0 && <p className="text-sm text-stub-muted">None of the shows in view has a place on the map yet.</p>}
      {unlabelled > 0 && (
        <p className="text-sm text-stub-muted">
          {unlabelled === 1 ? 'One dot has' : `${unlabelled} dots have`} no label because there was no room. Every city is in the table.
        </p>
      )}
      <Readout text={shown === null || !placed[shown] ? null : name(placed[shown])} />
    </div>
  );
}
