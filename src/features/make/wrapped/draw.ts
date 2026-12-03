// Drawing a year's Wrapped slides on canvas: 1080 by 1920, the size of a phone story.
// Ported from the Showbook catalog. Every slide comes with a written description (`alt`) that
// says what the slide says, for people who cannot see it.
//
// What may appear on a slide: the owner's own photos, venue and city names, and numbers.
// Never the names of who came along, and never anyone else's pictures.

import type { StubRecord } from '@/types';
import { parseIsoDay, stubShowDate } from '@/features/journal/lib/dates';
import { plural } from '@/features/journal/lib/format';
import type { WrappedData } from './data';
import { themesFor, type PaletteKey, type SlideTheme } from './palettes';

export const SLIDE_WIDTH = 1080;
export const SLIDE_HEIGHT = 1920;
const W = SLIDE_WIDTH;
const H = SLIDE_HEIGHT;

export interface Slide {
  /** Short name, such as "Cover" or "Venues". */
  label: string;
  /** The slide in words. */
  alt: string;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

/** A loaded picture that can be drawn on a slide. */
export type SlideImage = CanvasImageSource & { width: number; height: number };

const FONT = {
  display: '"Big Shoulders Display", Impact, sans-serif',
  sans: 'Archivo, "Helvetica Neue", Arial, sans-serif',
  mono: '"IBM Plex Mono", Menlo, monospace',
};
/** The fonts the slides use. Load these before drawing, or the first slides fall back to others. */
export const SLIDE_FONTS = ['900 100px "Big Shoulders Display"', '500 40px Archivo', '700 40px Archivo', '600 30px "IBM Plex Mono"', '500 30px "IBM Plex Mono"'];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const day = (stub: StubRecord): string => stubShowDate(stub);
const fmt = (iso: string, options: Intl.DateTimeFormatOptions): string => parseIsoDay(iso).toLocaleDateString('en-US', options);
const shortDate = (iso: string): string => fmt(iso, { month: 'short', day: 'numeric', year: 'numeric' });
const monthDay = (iso: string): string => fmt(iso, { month: 'short', day: 'numeric' });

// ---------- canvas helpers ----------

type Ctx = CanvasRenderingContext2D;

function font(ctx: Ctx, weight: number, size: number, family: string): void {
  ctx.font = `${weight} ${size}px ${family}`;
}

/** The largest size, stepping down from `max`, at which the text fits the width. Leaves that font set. */
function fitSize(ctx: Ctx, text: string, maxWidth: number, max: number, min: number, weight: number, family: string): number {
  let size = max;
  for (; size > min; size -= 4) {
    font(ctx, weight, size, family);
    if (ctx.measureText(text).width <= maxWidth) break;
  }
  font(ctx, weight, size, family);
  return size;
}

/** Draw text wrapped to a width. Returns the y of the line after the last. */
function wrapText(ctx: Ctx, text: string, x: number, y: number, maxWidth: number, lineHeight: number): number {
  let line = '';
  let yy = y;
  for (const word of String(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      ctx.fillText(line, x, yy);
      line = word;
      yy += lineHeight;
    } else {
      line = next;
    }
  }
  if (line) ctx.fillText(line, x, yy);
  return yy + lineHeight;
}

/** Halftone dots, growing towards the bottom. */
function dots(ctx: Ctx, color: string, x: number, y: number, w: number, h: number, step: number): void {
  ctx.fillStyle = color;
  for (let j = 0; j * step < h; j++) {
    for (let i = 0; i * step < w; i++) {
      const r = Math.max(0.5, step * 0.45 * ((j * step) / h));
      ctx.beginPath();
      ctx.arc(x + i * step + (j % 2 ? step / 2 : 0), y + j * step, r, 0, 7);
      ctx.fill();
    }
  }
}

/** Draw an image to fill a box, cropping the overflow and keeping a little more of the top. */
function cover(ctx: Ctx, image: SlideImage, x: number, y: number, w: number, h: number): void {
  const ratio = Math.max(w / image.width, h / image.height);
  const sw = w / ratio;
  const sh = h / ratio;
  ctx.drawImage(image, (image.width - sw) / 2, (image.height - sh) * 0.4, sw, sh, x, y, w, h);
}

/** The background, the dots, and the strip across the top that every slide shares. */
function frame(ctx: Ctx, th: SlideTheme, label: string, year: string): void {
  ctx.fillStyle = th.bg;
  ctx.fillRect(0, 0, W, H);
  dots(ctx, th.dots, 0, H - 300, W, 300, 24);
  ctx.fillStyle = th.fg;
  font(ctx, 600, 34, FONT.mono);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  // Hair spaces between the letters give the heading a little air.
  ctx.fillText(`SHOWBOOK WRAPPED ${year}`.split('').join(String.fromCharCode(8202)), 80, 120);
  if (label) {
    ctx.textAlign = 'right';
    ctx.fillText(label.toUpperCase(), W - 80, 120);
    ctx.textAlign = 'left';
  }
  ctx.fillRect(80, 150, W - 160, 4);
}

/** The gig-stamp mark: an accent disc with an offset shadow and a big S. */
function stampMark(ctx: Ctx, th: SlideTheme, x: number, y: number, size: number): void {
  const k = size / 120;
  const circle = (cx: number, cy: number, r: number): void => { ctx.beginPath(); ctx.arc(x + cx * k, y + cy * k, r * k, 0, 7); };
  ctx.fillStyle = th.fg; circle(65, 65, 52); ctx.fill();
  ctx.fillStyle = th.accent; circle(60, 60, 52); ctx.fill();
  ctx.lineWidth = 5 * k; ctx.strokeStyle = th.fg; ctx.stroke();
  ctx.fillStyle = th.bg;
  font(ctx, 900, Math.round(72 * k), FONT.display);
  ctx.textAlign = 'center';
  ctx.fillText('S', x + 60 * k, y + 81 * k);
  ctx.textAlign = 'left';
}

function bigNumber(ctx: Ctx, th: SlideTheme, value: string | number, y: number, max = 520): number {
  const text = String(value);
  const size = fitSize(ctx, text, W - 160, max, 120, 900, FONT.display);
  ctx.fillStyle = th.accent;
  ctx.fillText(text, 74, y);
  return size;
}

function heading(ctx: Ctx, th: SlideTheme, text: string, y: number, max = 120): number {
  ctx.fillStyle = th.fg;
  const size = fitSize(ctx, text.toUpperCase(), W - 160, max, 56, 900, FONT.display);
  return wrapText(ctx, text.toUpperCase(), 80, y, W - 160, size * 0.95);
}

function body(ctx: Ctx, th: SlideTheme, text: string, y: number, size = 46): number {
  ctx.fillStyle = th.fg;
  font(ctx, 500, size, FONT.sans);
  return wrapText(ctx, text, 80, y, W - 160, size * 1.3);
}

/** A numbered list of up to five names with a count under each. */
function rankList(ctx: Ctx, th: SlideTheme, rows: readonly [string, number][], y: number, unit: string): void {
  const few = rows.length <= 3;
  const step = few ? 230 : 150;
  const numberSize = few ? 160 : 110;
  const nameMax = few ? 120 : 78;
  const subSize = few ? 44 : 36;
  rows.slice(0, 5).forEach(([name, n], i) => {
    const yy = y + i * step;
    ctx.fillStyle = th.accent;
    font(ctx, 900, numberSize, FONT.display);
    ctx.fillText(String(i + 1), 80, yy);
    ctx.fillStyle = th.fg;
    fitSize(ctx, name.toUpperCase(), W - 360, nameMax, 40, 900, FONT.display);
    ctx.fillText(name.toUpperCase(), few ? 230 : 190, yy - (few ? 40 : 22));
    font(ctx, 500, subSize, FONT.mono);
    ctx.fillText(plural(n, unit), few ? 230 : 190, yy + (few ? 30 : 26));
  });
}

/** A column chart. The tallest column is in the accent colour. */
function bars(ctx: Ctx, th: SlideTheme, values: readonly number[], labels: readonly string[], y: number, h: number): void {
  const max = Math.max(...values, 1);
  const width = (W - 160) / values.length;
  values.forEach((v, i) => {
    const height = Math.round(((h - 60) * v) / max);
    ctx.fillStyle = v === max ? th.accent : th.fg;
    ctx.globalAlpha = v === max ? 1 : 0.82;
    ctx.fillRect(80 + i * width + 6, y + h - 60 - height, width - 12, Math.max(height, v ? 8 : 2));
    ctx.globalAlpha = 1;
    ctx.fillStyle = th.fg;
    font(ctx, 600, 30, FONT.mono);
    ctx.textAlign = 'center';
    ctx.fillText(labels[i], 80 + i * width + width / 2, y + h - 12);
    if (v) {
      font(ctx, 800, 40, FONT.display);
      ctx.fillText(String(v), 80 + i * width + width / 2, y + h - 74 - height);
    }
    ctx.textAlign = 'left';
  });
}

// ---------- the slides ----------

/**
 * Build the slides for a year. `images` are the loaded pictures for `d.photos`, in the same
 * order, with null for any that could not be loaded. Slides that need something the year does
 * not have (trips, setlists, festivals, enough photos) are left out.
 */
export function buildSlides(d: WrappedData, palette: PaletteKey, images: readonly (SlideImage | null)[]): Slide[] {
  const Y = d.year;
  const slides: Slide[] = [];
  const add = (label: string, alt: string, draw: Slide['draw']): void => { slides.push({ label, alt, draw }); };
  const themes = themesFor(palette);
  const th = (i: number): SlideTheme => themes[i % themes.length];
  const loaded = images.filter((image): image is SlideImage => image !== null);
  const everyDays = Math.round(365 / d.shows.length);
  const cityCount = plural(d.cities.length, 'city', 'cities');

  add('Cover', `Showbook Wrapped ${Y}: my year in live music, ${plural(d.shows.length, 'show')}.`, (ctx) => {
    const t = th(0);
    frame(ctx, t, '', Y);
    const first = images[0];
    if (first) {
      ctx.save(); ctx.beginPath(); ctx.rect(80, 220, W - 160, 820); ctx.clip();
      cover(ctx, first, 80, 220, W - 160, 820);
      ctx.restore();
      ctx.strokeStyle = t.fg; ctx.lineWidth = 6; ctx.strokeRect(80, 220, W - 160, 820);
    }
    ctx.fillStyle = t.fg;
    font(ctx, 900, 150, FONT.display);
    ctx.fillText('MY YEAR', 74, 1220);
    ctx.fillText('IN SHOWS', 74, 1360);
    bigNumber(ctx, t, Y, 1700, 380);
  });

  add('Shows', `In ${Y} I went to ${plural(d.shows.length, 'show')}: ${plural(d.artists.length, 'artist')}, ${plural(d.venues.length, 'venue')}, ${cityCount}. About one every ${everyDays} days.`, (ctx) => {
    const t = th(1);
    frame(ctx, t, 'The count', Y);
    bigNumber(ctx, t, d.shows.length, 720, 560);
    const y = heading(ctx, t, 'shows', 860, 150);
    body(ctx, t, `${plural(d.artists.length, 'artist')} · ${plural(d.venues.length, 'venue')} · ${cityCount}`, y + 40, 52);
    body(ctx, t, `That's one about every ${everyDays} days.`, y + 140, 52);
  });

  const again = d.artists.filter(([, n]) => n > 1);
  if (again.length > 0) {
    add('Most seen', `Artists I saw most in ${Y}: ${again.slice(0, 5).map(([name, n]) => `${name} (${n})`).join(', ')}.`, (ctx) => {
      const t = th(2);
      frame(ctx, t, 'On repeat', Y);
      heading(ctx, t, 'Saw them again and again', 320, 120);
      rankList(ctx, t, again, 760, 'time');
    });
  } else {
    add('No repeats', `In ${Y} I saw ${plural(d.artists.length, 'artist')} and never the same one twice.`, (ctx) => {
      const t = th(2);
      frame(ctx, t, 'No repeats', Y);
      bigNumber(ctx, t, d.artists.length, 760, 520);
      heading(ctx, t, 'artists, never the same one twice', 920, 120);
    });
  }

  add('Venues', `Where I went most in ${Y}: ${d.venues.slice(0, 5).map(([name, n]) => `${name} (${n})`).join(', ')}.`, (ctx) => {
    const t = th(3);
    frame(ctx, t, 'Home stages', Y);
    heading(ctx, t, "Where you'd find me", 320, 120);
    rankList(ctx, t, d.venues, 760, 'show');
  });

  if (d.trips > 0 && d.home) {
    const homeCity = d.home.split(',')[0];
    add('Road trips', `In ${Y} I took ${plural(d.trips, 'trip')} for music, about ${d.miles.toLocaleString('en-US')} miles round trip: ${d.awayCities.join('; ')}.`, (ctx) => {
      const t = th(0);
      frame(ctx, t, 'On the road', Y);
      bigNumber(ctx, t, d.miles.toLocaleString('en-US'), 700, 400);
      const y = heading(ctx, t, 'miles for music', 850, 140);
      body(ctx, t, `${plural(d.trips, 'trip')} out of ${homeCity}:`, y + 40, 50);
      ctx.fillStyle = t.fg;
      font(ctx, 900, 64, FONT.display);
      d.awayCities.slice(0, 6).forEach((city, i) => ctx.fillText(city.toUpperCase(), 80, y + 170 + i * 84));
    });
  }

  const bestMonth = d.months.indexOf(Math.max(...d.months));
  add('Months', `My busiest month in ${Y} was ${MONTHS[bestMonth]}, with ${plural(d.months[bestMonth], 'show')}. By month: ${d.months.map((n, i) => `${MONTHS[i]} ${n}`).join(', ')}.`, (ctx) => {
    const t = th(1);
    frame(ctx, t, 'Month by month', Y);
    const y = heading(ctx, t, `Busiest month: ${MONTHS[bestMonth]}`, 320, 120);
    body(ctx, t, `${plural(d.months[bestMonth], 'show')} in ${fmt(`${Y}-${String(bestMonth + 1).padStart(2, '0')}-01`, { month: 'long' })}.`, y + 20, 50);
    bars(ctx, t, d.months, MONTHS.map((m) => m[0]), 820, 700);
  });

  const bestNight = d.weekdays.indexOf(Math.max(...d.weekdays));
  add('Night of the week', `My most common show night in ${Y}: ${WEEKDAYS[bestNight]} (${d.weekdays[bestNight]}).`, (ctx) => {
    const t = th(2);
    frame(ctx, t, 'Night out', Y);
    heading(ctx, t, `${WEEKDAYS[bestNight]} people`, 340, 150);
    body(ctx, t, `${plural(d.weekdays[bestNight], 'show')} on a ${WEEKDAYS[bestNight]}.`, 520, 52);
    bars(ctx, t, d.weekdays, DAYS.map((name) => name.slice(0, 2)), 760, 760);
  });

  if (d.genres.length > 0) {
    add('Genres', `Genres in ${Y}: ${d.genres.slice(0, 5).map(([name, n]) => `${name} ${n}`).join(', ')}.`, (ctx) => {
      const t = th(3);
      frame(ctx, t, 'The sound', Y);
      heading(ctx, t, `Mostly ${d.genres[0][0]}`, 320, 140);
      const total = d.shows.length;
      d.genres.slice(0, 5).forEach(([name, n], i) => {
        const y = 600 + i * 180;
        const width = Math.max(30, ((W - 160) * n) / total);
        ctx.fillStyle = i ? t.fg : t.accent;
        ctx.globalAlpha = i ? 0.85 : 1;
        ctx.fillRect(80, y, width, 70);
        ctx.globalAlpha = 1;
        ctx.fillStyle = t.fg;
        font(ctx, 900, 60, FONT.display);
        ctx.fillText(name.toUpperCase(), 80, y + 140);
        font(ctx, 500, 36, FONT.mono);
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round((100 * n) / total)}%`, W - 80, y + 140);
        ctx.textAlign = 'left';
      });
    });
  }

  if (d.songs > 0) {
    const top = d.topSong;
    add('Songs', `At least ${d.songs} songs heard live in ${Y} (from ${plural(d.songShows, 'setlist')})${d.covers ? `, including ${plural(d.covers, 'cover')}` : ''}.${top ? ` Heard most: ${top.title} by ${top.artist}, ${top.count} times.` : ''}`, (ctx) => {
      const t = th(0);
      frame(ctx, t, 'Setlists', Y);
      body(ctx, t, 'At least', 330, 56);
      bigNumber(ctx, t, d.songs, 760, 480);
      let y = heading(ctx, t, 'songs heard live', 900, 140);
      body(ctx, t, `from ${plural(d.songShows, 'setlist')}${d.covers ? `, ${plural(d.covers, 'cover')} among them` : ''}.`, y + 20, 48);
      if (top) {
        y = body(ctx, t, 'Heard most:', y + 170, 44);
        ctx.fillStyle = t.fg;
        const size = fitSize(ctx, top.title.toUpperCase(), W - 160, 110, 50, 900, FONT.display);
        ctx.fillText(top.title.toUpperCase(), 80, y + size * 0.6);
        body(ctx, t, `${top.artist} · ${top.count} times`, y + size * 0.6 + 80, 44);
      }
    });
  }

  for (const festival of d.festivals) {
    const days = new Set(festival.sets.map(day)).size;
    add('Festival', `${festival.name} ${festival.year}: ${plural(festival.sets.length, 'set')} over ${plural(days, 'day')}, including ${festival.sets.slice(0, 6).map((s) => s.artistName).join(', ')}.`, (ctx) => {
      const t = th(1);
      frame(ctx, t, 'Festival', Y);
      let y = heading(ctx, t, festival.name, 320, 130);
      bigNumber(ctx, t, festival.sets.length, y + 380, 420);
      y = heading(ctx, t, `sets in ${plural(days, 'day')}`, y + 520, 100);
      ctx.fillStyle = t.fg;
      const rows = Math.max(3, Math.min(festival.sets.length, Math.floor((1580 - y) / 62)));
      festival.sets.slice(0, rows).forEach((s, i) => {
        fitSize(ctx, s.artistName, W - 160, 44, 26, 700, FONT.sans);
        ctx.fillText(s.artistName, 80, y + 40 + i * 62);
      });
      if (festival.sets.length > rows) {
        font(ctx, 500, 36, FONT.mono);
        ctx.fillText(`and ${festival.sets.length - rows} more`, 80, y + 40 + rows * 62);
      }
    });
  }

  const week = d.busiestWeek;
  const wait = d.longestWait;
  add('Streaks', `Busiest stretch of ${Y}: ${plural(week.count, 'show')} in a week, ${shortDate(week.from)} to ${shortDate(week.to)}.${wait ? ` Longest wait: ${wait.days} days.` : ''}`, (ctx) => {
    const t = th(2);
    frame(ctx, t, 'Streaks', Y);
    heading(ctx, t, 'Busiest week', 320, 140);
    bigNumber(ctx, t, week.count, 820, 460);
    const y = body(ctx, t, `shows from ${monthDay(week.from)} to ${monthDay(week.to)}.`, 920, 52);
    if (wait) {
      heading(ctx, t, 'Longest wait', y + 140, 110);
      body(ctx, t, `${wait.days} days, ${monthDay(day(wait.from))} to ${monthDay(day(wait.to))}.`, y + 260, 52);
    }
  });

  const first = d.shows[0];
  const last = d.shows[d.shows.length - 1];
  add('First and last', `First show of ${Y}: ${first.artistName} at ${first.venueName}, ${shortDate(day(first))}. Last: ${last.artistName} at ${last.venueName}, ${shortDate(day(last))}.`, (ctx) => {
    const t = th(3);
    frame(ctx, t, 'Bookends', Y);
    ([['First', first, 320], ['Last', last, 1040]] as const).forEach(([label, s, y]) => {
      ctx.fillStyle = t.accent;
      font(ctx, 600, 40, FONT.mono);
      ctx.fillText(`${label.toUpperCase()} · ${fmt(day(s), { month: 'long', day: 'numeric' }).toUpperCase()}`, 80, y);
      ctx.fillStyle = t.fg;
      const size = fitSize(ctx, s.artistName.toUpperCase(), W - 160, 150, 60, 900, FONT.display);
      const yy = wrapText(ctx, s.artistName.toUpperCase(), 80, y + size + 10, W - 160, size * 0.95);
      body(ctx, t, s.venueName + (s.city ? `, ${s.city}` : ''), yy + 10, 46);
    });
  });

  if (loaded.length >= 4) {
    add('Photos', `I took ${d.photoCount} photos at shows in ${Y}. A wall of ${loaded.length} of them from the stage.`, (ctx) => {
      const t = th(0);
      frame(ctx, t, 'From the crowd', Y);
      const y = heading(ctx, t, `${d.photoCount.toLocaleString('en-US')} photos`, 300, 140);
      const columns = 3;
      const width = (W - 160 - 2 * 16) / columns;
      const height = width * 1.15;
      loaded.slice(0, 9).forEach((image, i) => {
        const x = 80 + (i % columns) * (width + 16);
        const yy = y + 40 + Math.floor(i / columns) * (height + 16);
        ctx.save(); ctx.beginPath(); ctx.rect(x, yy, width, height); ctx.clip();
        cover(ctx, image, x, yy, width, height);
        ctx.restore();
      });
    });
  }

  const topVenue = d.venues[0];
  const topGenre = d.genres[0];
  const glance: [string, string | number][] = [
    ['Shows', d.shows.length], ['Artists', d.artists.length], ['Venues', d.venues.length], ['Cities', d.cities.length],
    ['Miles for music', d.miles ? d.miles.toLocaleString('en-US') : '0'], ['Songs heard live', d.songs ? `${d.songs}+` : '—'],
    ['Photos taken', d.photoCount.toLocaleString('en-US')], ['Busiest month', MONTHS[bestMonth]],
  ];
  const mostSeen = again.length > 0 ? `${again[0][0]} (${again[0][1]} times)` : 'nobody twice';
  add('At a glance', `${Y} at a glance: ${glance.map(([label, value]) => `${label} ${value}`).join(', ')}. Most seen: ${mostSeen}. Top venue: ${topVenue ? topVenue[0] : ''}. Top genre: ${topGenre ? topGenre[0] : ''}.`, (ctx) => {
    const t = th(2);
    frame(ctx, t, 'At a glance', Y);
    heading(ctx, t, `${Y} at a glance`, 300, 130);
    glance.forEach(([label, value], i) => {
      const x = 80 + (i % 2) * 470;
      const y = 520 + Math.floor(i / 2) * 230;
      ctx.fillStyle = t.accent;
      fitSize(ctx, String(value), 430, 140, 50, 900, FONT.display);
      ctx.fillText(String(value), x, y + 100);
      ctx.fillStyle = t.fg;
      font(ctx, 600, 34, FONT.mono);
      // Low enough that the tail of a "g" in "Aug" clears the label.
      ctx.fillText(label.toUpperCase(), x, y + 166);
    });
    ctx.fillStyle = t.fg;
    ctx.fillRect(80, 1440, W - 160, 3);
    ([
      ['Most seen', again.length > 0 ? `${again[0][0]} · ${again[0][1]}×` : 'Nobody twice'],
      ['Top venue', topVenue ? topVenue[0] : ''],
      ['Top genre', topGenre ? topGenre[0] : ''],
    ] as const).forEach(([label, value], i) => {
      const y = 1510 + i * 58;
      font(ctx, 600, 30, FONT.mono);
      ctx.fillText(label.toUpperCase(), 80, y);
      fitSize(ctx, value, W - 420, 40, 24, 700, FONT.sans);
      ctx.fillText(value, 340, y);
    });
  });

  add('Every show', `Every show of ${Y}: ${d.shows.map((s) => `${s.artistName} (${monthDay(day(s))})`).join(', ')}.`, (ctx) => {
    const t = th(3);
    frame(ctx, t, 'Every show', Y);
    const y = heading(ctx, t, `Every show of ${Y}`, 290, 120);
    const count = d.shows.length;
    const columns = count > 22 ? 2 : 1;
    const perColumn = Math.ceil(count / columns);
    const lineHeight = Math.min(66, Math.floor((1600 - y) / perColumn));
    const size = Math.max(20, Math.min(40, Math.floor(lineHeight * 0.62)));
    const columnWidth = (W - 160 - (columns - 1) * 40) / columns;
    d.shows.forEach((s, i) => {
      const x = 80 + Math.floor(i / perColumn) * (columnWidth + 40);
      const yy = y + 20 + (i % perColumn) * lineHeight;
      ctx.fillStyle = t.accent;
      font(ctx, 600, Math.round(size * 0.8), FONT.mono);
      ctx.fillText(fmt(day(s), { month: 'numeric', day: 'numeric' }), x, yy);
      ctx.fillStyle = t.fg;
      const dateWidth = Math.round(size * 0.8) * 3.3;
      const room = columnWidth - dateWidth - 10;
      font(ctx, 700, size, FONT.sans);
      let name = s.artistName;
      if (ctx.measureText(name).width > room) {
        while (name.length > 3 && ctx.measureText(`${name}…`).width > room) name = name.slice(0, -1);
        name = `${name.trimEnd()}…`;
      }
      ctx.fillText(name, x + dateWidth, yy);
    });
  });

  add('Thanks', `That was ${Y}: ${plural(d.shows.length, 'show')}, ${plural(d.artists.length, 'artist')}, ${plural(d.venues.length, 'venue')}. See you at the next one. Made with Showbook.`, (ctx) => {
    const t = th(1);
    frame(ctx, t, '', Y);
    ctx.fillStyle = t.fg;
    font(ctx, 900, 170, FONT.display);
    ctx.fillText('SEE YOU', 74, 560);
    ctx.fillText('AT THE', 74, 730);
    ctx.fillStyle = t.accent;
    ctx.fillText('NEXT ONE', 74, 900);
    body(ctx, t, `${plural(d.shows.length, 'show')} · ${plural(d.artists.length, 'artist')} · ${plural(d.venues.length, 'venue')}`, 1060, 52);
    stampMark(ctx, t, 80, 1598, 120);
    ctx.fillStyle = t.fg;
    font(ctx, 900, 90, FONT.display);
    ctx.fillText('SHOWBOOK', 230, 1700);
  });

  return slides;
}
