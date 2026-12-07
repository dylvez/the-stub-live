// Whether a venue source is still being read properly, worked out from its recent reads.
// Everything the Health page says about a source comes from here, in words, so it can be
// tested without a screen.

import type { SourceInfo, SourceRun } from '@/types/admin';

/** working: nothing to do. look: read, but something is off. failed: the last read did not work. never: no read yet. */
export type HealthState = 'working' | 'look' | 'failed' | 'never';

export interface RoomHealth {
  key: string;
  name: string;
  /** Shows at the last read that worked, or null if none has. */
  shows: number | null;
  /** The middle count of the reads before it, or null with too little history. */
  usual: number | null;
  warning?: string;
}

export interface SourceHealth {
  state: HealthState;
  warnings: string[];
  lastRead: Date | null;
  /** The last read that worked. */
  lastGood: Date | null;
  shows: number | null;
  /** Counts from the reads before the latest, newest first. */
  earlier: number[];
  rooms: RoomHealth[];
}

/** The reader runs every 12 hours. A source not read for this long has missed two runs. */
const STALE_HOURS = 30;
/** How many earlier reads "usual" is taken from. */
const HISTORY = 6;
/** A "usual" count below this is too small to call a drop from. */
const MIN_USUAL = 4;

const HOUR = 3600 * 1000;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

const pages = (n: number): string => (n === 1 ? '1 page' : `${n} pages`);

/** "more than a day", "2 days", "3 days". */
function howLong(hours: number): string {
  const days = Math.floor(hours / 24);
  return days < 2 ? 'more than a day' : `${days} days`;
}

const fellSharply = (now: number, usual: number | null): boolean =>
  usual !== null && usual >= MIN_USUAL && now > 0 && now < usual / 2;

/** What to say about one source. `runs` may be in any order. */
export function healthOf(source: Pick<SourceInfo, 'rooms'>, runs: SourceRun[], now: Date): SourceHealth {
  const newestFirst = [...runs].sort((a, b) => b.readAt.getTime() - a.readAt.getTime());
  const latest = newestFirst.at(0);
  if (!latest) {
    return {
      state: 'never', warnings: ['Not read yet.'], lastRead: null, lastGood: null, shows: null, earlier: [],
      rooms: source.rooms.map((room) => ({ ...room, shows: null, usual: null })),
    };
  }

  const good = newestFirst.filter((run) => run.ok);
  const lastGood = good.at(0) ?? null;
  // The reads that worked before the last one that worked: what "usual" is taken from.
  const before = good.slice(1, 1 + HISTORY);
  const usual = median(before.map((run) => run.shows));
  const warnings: string[] = [];

  const staleHours = (now.getTime() - latest.readAt.getTime()) / HOUR;
  if (staleHours > STALE_HOURS) warnings.push(`Not read for ${howLong(staleHours)}.`);

  if (!latest.ok) {
    warnings.push(/robots\.txt/i.test(latest.error ?? '')
      ? "The site's robots.txt no longer allows reading."
      : `The last read failed: ${latest.error || 'no reason was recorded'}.`);
    warnings.push(lastGood ? 'The shows from the last read that worked are still listed.' : 'No read has worked yet.');
  } else {
    if (latest.shows === 0) warnings.push('No shows found.');
    if (latest.unrecognised > 0) {
      warnings.push(`${pages(latest.unrecognised)} ${latest.unrecognised === 1 ? 'was' : 'were'} not recognised. The site's layout may have changed.`);
    }
    if (latest.failed > 0) warnings.push(`${pages(latest.failed)} could not be read.`);
    if (fellSharply(latest.shows, usual)) {
      warnings.push(`Far fewer shows than usual: ${latest.shows}, where earlier reads found about ${usual}.`);
    }
  }

  const rooms = source.rooms.map((room): RoomHealth => {
    const shows = lastGood ? lastGood.byRoom[room.key] ?? 0 : null;
    const roomUsual = median(before.map((run) => run.byRoom[room.key] ?? 0));
    let warning: string | undefined;
    // A room is judged only on a read that worked, and only when the source lists other rooms
    // too: a source's only room being empty is already said above.
    if (latest.ok && shows !== null && source.rooms.length > 1) {
      // A catch-all room, for shows that name no room, is usually empty: that is not a fault.
      if (shows === 0) warning = room.fallback ? undefined : 'No shows listed.';
      else if (fellSharply(shows, roomUsual)) warning = 'Far fewer than usual.';
    }
    return { ...room, shows, usual: roomUsual, warning };
  });

  const anyWarning = warnings.length > 0 || rooms.some((room) => room.warning);
  return {
    state: !latest.ok ? 'failed' : anyWarning ? 'look' : 'working',
    warnings,
    lastRead: latest.readAt,
    lastGood: lastGood ? lastGood.readAt : null,
    shows: lastGood ? lastGood.shows : null,
    earlier: before.map((run) => run.shows),
    rooms,
  };
}

/** Sources that need attention first: failed, then needing a look, then never read, then working. */
export function mostUrgentFirst<T extends { health: { state: HealthState }; source: { label: string } }>(judged: T[]): T[] {
  const rank: Record<HealthState, number> = { failed: 0, look: 1, never: 2, working: 3 };
  return [...judged].sort((a, b) => rank[a.health.state] - rank[b.health.state] || a.source.label.localeCompare(b.source.label));
}

/** One sentence for the top of the page. */
export function summaryOf(states: HealthState[]): string {
  const total = states.length;
  if (total === 0) return 'No sources yet.';
  const off = states.filter((state) => state !== 'working').length;
  const sources = total === 1 ? '1 source' : `${total} sources`;
  if (off === 0) return total === 1 ? 'The 1 source was read without problems.' : `All ${sources} were read without problems.`;
  return `${off} of ${sources} ${off === 1 ? 'needs' : 'need'} a look.`;
}

/** "3 hours ago", "2 days ago": how long before `now` a moment was. */
export function ago(when: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - when.getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  return `${Math.round(hours / 24)} days ago`;
}
