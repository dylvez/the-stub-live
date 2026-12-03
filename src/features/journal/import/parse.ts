// Reading a list of past shows that someone pasted or uploaded. Pure: no network, no storage.

import { isIsoDay } from '../lib/dates';

/** The most rows one import takes. Longer lists are cut here and the person is told. */
export const MAX_ROWS = 200;

export interface ParsedRow {
  /** The line or row number in what was pasted or uploaded, starting at 1. */
  key: number;
  /** The line as typed, for showing beside what was understood. */
  raw: string;
  artist: string;
  /** "YYYY-MM-DD" when a full date was given. */
  date?: string;
  /** When only a year, or a month and year, was given. */
  year?: string;
  month?: number;
  venue?: string;
  city?: string;
  state?: string;
  genre?: string;
  companions?: string[];
}

export interface ParseResult {
  rows: ParsedRow[];
  /** Lines that had no artist and were left out, as typed. */
  skipped: string[];
  /** True when the list was longer than MAX_ROWS and was cut. */
  truncated: boolean;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_WORD = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const pad = (n: number): string => String(n).padStart(2, '0');
const monthNumber = (word: string): number => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

interface FoundDate {
  date?: string;
  year?: string;
  month?: number;
  /** The text with the date taken out. */
  rest: string;
}

function fullYear(text: string, now: Date): number {
  const n = Number(text);
  if (text.length === 4) return n;
  // "23" is 2023; "97" is 1997. Two-digit years up to next year count as this century.
  return n <= (now.getFullYear() % 100) + 1 ? 2000 + n : 1900 + n;
}

/**
 * Find a date in a line: 2023-02-21, 2/21/2023, 2/21/23, Feb 21 2023, 21 Feb 2023, Feb 2023,
 * 2/2023, or a bare year. Numeric dates are read as month/day/year. A date that does not exist is ignored.
 */
export function findDate(text: string, now: Date = new Date()): FoundDate {
  const cut = (m: RegExpExecArray): string => `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
  const day = (y: number, mo: number, d: number): string | null => {
    const iso = `${y}-${pad(mo)}-${pad(d)}`;
    return isIsoDay(iso) ? iso : null;
  };

  let m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(text);
  if (m) {
    const iso = day(+m[1], +m[2], +m[3]);
    if (iso) return { date: iso, rest: cut(m) };
  }
  m = /\b(\d{1,2})[/.](\d{1,2})[/.](\d{4}|\d{2})\b/.exec(text);
  if (m) {
    const iso = day(fullYear(m[3], now), +m[1], +m[2]);
    if (iso) return { date: iso, rest: cut(m) };
  }
  m = new RegExp(`\\b${MONTH_WORD}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i').exec(text);
  if (m) {
    const iso = day(+m[3], monthNumber(m[1]), +m[2]);
    if (iso) return { date: iso, rest: cut(m) };
  }
  m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_WORD}\\.?,?\\s+(\\d{4})\\b`, 'i').exec(text);
  if (m) {
    const iso = day(+m[3], monthNumber(m[2]), +m[1]);
    if (iso) return { date: iso, rest: cut(m) };
  }
  m = new RegExp(`\\b${MONTH_WORD}\\.?,?\\s+(\\d{4})\\b`, 'i').exec(text);
  if (m) return { year: m[2], month: monthNumber(m[1]), rest: cut(m) };

  // 9/2025: a month and a year
  m = /\b(\d{1,2})\/(\d{4})\b/.exec(text);
  if (m && +m[1] >= 1 && +m[1] <= 12) return { year: m[2], month: +m[1], rest: cut(m) };

  // A bare year counts only at the end of the line, and only if something is left over that
  // could be an artist ("The 1975" is a band, not a show in 1975).
  m = /(?:^|[\s,(|@–—-])((?:19[5-9]\d|20\d{2}))\)?\s*$/.exec(text);
  if (m) {
    const rest = text.slice(0, m.index).replace(/[\s,(|@–—-]+$/, '');
    if (/[\p{L}\p{N}]{2,}/u.test(rest.replace(/^\s*the\s*$/i, ''))) return { year: m[1], rest };
  }
  return { rest: text };
}

const tidy = (text: string | undefined): string => (text ?? '').replace(/\s+/g, ' ').replace(/^[\s,;|@–—-]+|[\s,;|@–—-]+$/g, '').trim();

/** Split what is left of a line into artist, venue, city and state. */
function splitPlace(rest: string): Pick<ParsedRow, 'artist' | 'venue' | 'city' | 'state'> {
  const parts = rest
    .split(/\t|\s+\|\s+|\s+@\s+|\s+[–—-]\s+|;\s*|,\s+/)
    .map(tidy)
    .filter(Boolean);
  const [artist = '', venue, third, fourth] = parts;
  let city = third;
  let state = fourth && /^[A-Za-z]{2}$/.test(fourth) ? fourth.toUpperCase() : undefined;
  // "Richmond VA" in one piece
  const cityState = city ? /^(.*\S)\s+([A-Z]{2})$/.exec(city) : null;
  if (cityState && !state) {
    city = cityState[1];
    state = cityState[2];
  }
  return {
    artist,
    ...(venue ? { venue } : {}),
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
  };
}

/** Read one pasted line. Returns null when there is no artist in it. */
export function parseLine(line: string, key: number, now: Date = new Date()): ParsedRow | null {
  const raw = line.trim();
  // List markers: "1.", "2)", "-", "*", "•", "[ ]", "[x]"
  const text = raw.replace(/^(?:\d{1,3}[.)]\s+|[-*•]\s+|\[[ xX]?\]\s*)+/, '');
  const found = findDate(text, now);
  const place = splitPlace(found.rest);
  if (!place.artist) return null;
  return {
    key,
    raw,
    ...place,
    ...(found.date ? { date: found.date } : {}),
    ...(found.year ? { year: found.year } : {}),
    ...(found.month ? { month: found.month } : {}),
  };
}

/** Read a pasted list, one show per line. */
export function parsePasted(text: string, now: Date = new Date()): ParseResult {
  const rows: ParsedRow[] = [];
  const skipped: string[] = [];
  let truncated = false;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    if (rows.length >= MAX_ROWS) { truncated = true; break; }
    const row = parseLine(lines[i], i + 1, now);
    if (row) rows.push(row);
    else skipped.push(lines[i].trim());
  }
  return { rows, skipped, truncated };
}

// ---------- spreadsheets ----------

/** Read comma-, tab- or semicolon-separated text, with "quoted, cells" and "" for a quote. */
export function parseTable(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const count = (ch: string): number => firstLine.split(ch).length - 1;
  const delimiter = count('\t') > 0 && count('\t') >= count(',') ? '\t' : count(';') > count(',') ? ';' : ',';

  const table: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      table.push(row); row = [];
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) { row.push(cell); table.push(row); }
  return table.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
}

export const FIELDS = ['artist', 'date', 'venue', 'city', 'state', 'genre', 'companions'] as const;
export type Field = (typeof FIELDS)[number];
/** Which column holds each field; -1 when none does. */
export type ColumnMap = Record<Field, number>;

const HEADER_WORDS: Record<Field, RegExp> = {
  artist: /^(artist|artists|band|act|performer|headliner|show|who played)$/i,
  date: /^(date|show date|when|day)$/i,
  venue: /^(venue|where|place|location|hall)$/i,
  city: /^(city|town)$/i,
  state: /^(state|st|region|province)$/i,
  genre: /^(genre|style|type|kind)$/i,
  companions: /^(with|went with|companions|attendees|who came|friends|people)$/i,
};

/** True when the first row reads like column headings rather than a show. */
export function looksLikeHeader(firstRow: readonly string[]): boolean {
  return firstRow.some((cell) => FIELDS.some((f) => HEADER_WORDS[f].test(cell.trim())));
}

/** Guess which column is which from the headings. With no headings: artist, then date. */
export function guessColumns(firstRow: readonly string[]): ColumnMap {
  const map = Object.fromEntries(FIELDS.map((f) => [f, -1])) as ColumnMap;
  if (!looksLikeHeader(firstRow)) {
    map.artist = 0;
    const dateColumn = firstRow.findIndex((cell) => !!findDate(cell).date);
    map.date = dateColumn;
    return map;
  }
  firstRow.forEach((cell, index) => {
    for (const field of FIELDS) {
      if (map[field] === -1 && HEADER_WORDS[field].test(cell.trim())) { map[field] = index; break; }
    }
  });
  return map;
}

/** Turn spreadsheet rows into shows, using the chosen columns. */
export function rowsFromTable(table: readonly string[][], columns: ColumnMap, hasHeader: boolean, now: Date = new Date()): ParseResult {
  const rows: ParsedRow[] = [];
  const skipped: string[] = [];
  let truncated = false;
  const cell = (r: readonly string[], field: Field): string => (columns[field] >= 0 ? tidy(r[columns[field]]) : '');

  for (let i = hasHeader ? 1 : 0; i < table.length; i++) {
    const r = table[i];
    const raw = r.filter(Boolean).join(', ');
    if (rows.length >= MAX_ROWS) { truncated = true; break; }
    const artist = cell(r, 'artist');
    if (!artist) { skipped.push(raw); continue; }
    // In a date column a year on its own is a year; there is no band name to confuse it with.
    const dateCell = cell(r, 'date');
    const found: FoundDate = /^(19[5-9]\d|20\d{2})$/.test(dateCell) ? { year: dateCell, rest: '' } : findDate(dateCell, now);
    const venue = cell(r, 'venue');
    const city = cell(r, 'city');
    const state = cell(r, 'state');
    const genre = cell(r, 'genre');
    const companions = cell(r, 'companions').split(/\s*[,;&/]\s*|\s+and\s+/i).map(tidy).filter(Boolean);
    rows.push({
      key: i + 1,
      raw,
      artist,
      ...(found.date ? { date: found.date } : {}),
      ...(found.year ? { year: found.year } : {}),
      ...(found.month ? { month: found.month } : {}),
      ...(venue ? { venue } : {}),
      ...(city ? { city } : {}),
      ...(state ? { state: state.toUpperCase() } : {}),
      ...(genre ? { genre } : {}),
      ...(companions.length > 0 ? { companions } : {}),
    });
  }
  return { rows, skipped, truncated };
}
