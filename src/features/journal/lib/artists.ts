/**
 * Counting artists the way the Showbook catalog does: a double bill counts for each act, and
 * small differences in how a name was typed ("The", "Trio", accents, punctuation) are ignored.
 */

/** Separators between acts on one bill: "A / B", "A w/ B", "A, B". */
const BILL_SPLIT = /\s*\/\s*|\s+w\/\s+|,\s+/;
const TRAILING_GROUP = /\s+(trio|quartet|band|and friends|& friends)$/;
const TRAILING_GROUP_LABEL = /\s+(Trio|Quartet|and Friends)$/i;

/** The act's name without a tour or programme title after a colon ("Artist: Tour Name"). */
function beforeColon(part: string): string {
  return part.includes(':') ? part.split(':')[0] : part;
}

/** The separate acts named in an artist field, as typed. */
export function artistParts(name: string): string[] {
  return (name ?? '')
    .split(BILL_SPLIT)
    .map((part) => beforeColon(part).trim())
    .filter(Boolean);
}

function keyOf(part: string): string {
  return part
    .normalize('NFD')
    .replace(/\p{M}/gu, '') // accents: "Beyoncé" and "Beyonce" are one artist
    .normalize('NFC') // put back together scripts that NFD takes apart, such as Hangul
    .toLowerCase()
    .replace(/^the\s+/, '')
    .replace(TRAILING_GROUP, '')
    .replace(/[^\p{L}\p{N}& +]/gu, '')
    .trim();
}

/** One matching key per act on the bill. Fragments of a single character are dropped. */
export function artistKeys(name: string): string[] {
  return artistParts(name)
    .map(keyOf)
    .filter((key) => key.length > 1);
}

/**
 * A display name for a key: the first way it was typed among `names`, without a trailing
 * "Trio", "Quartet" or "and Friends". Falls back to the key itself.
 */
export function artistLabel(key: string, names: Iterable<string>): string {
  for (const name of names) {
    for (const part of artistParts(name)) {
      if (keyOf(part) === key) return part.replace(TRAILING_GROUP_LABEL, '').trim();
    }
  }
  return key;
}

/** How many of the given artist fields each act appears in, most seen first. */
export function countArtists(names: Iterable<string>): { key: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const name of names) {
    for (const key of new Set(artistKeys(name))) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts, ([key, count]) => ({ key, count })).sort(
    (a, b) => b.count - a.count || a.key.localeCompare(b.key),
  );
}
