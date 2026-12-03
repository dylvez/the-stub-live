import { describe, expect, it } from 'vitest';
import {
  MAX_ROWS, findDate, guessColumns, looksLikeHeader, parseLine, parsePasted, parseTable, rowsFromTable,
} from './parse';

const NOW = new Date(2026, 11, 3);
const line = (text: string) => parseLine(text, 1, NOW);

describe('findDate', () => {
  it('reads full dates in several forms', () => {
    for (const text of ['2023-02-21', '2/21/2023', '02/21/2023', '2.21.2023', '2/21/23', 'Feb 21, 2023', 'February 21st 2023', '21 Feb 2023', '21st February, 2023', 'Feb. 21 2023']) {
      expect(findDate(`Cory Wong ${text}`, NOW).date, text).toBe('2023-02-21');
    }
  });

  it('reads numeric dates as month, day, year', () => {
    expect(findDate('3/4/2024', NOW).date).toBe('2024-03-04');
  });

  it('puts two-digit years in the right century', () => {
    expect(findDate('8/10/26', NOW).date).toBe('2026-08-10');
    expect(findDate('8/10/97', NOW).date).toBe('1997-08-10');
  });

  it('ignores dates that do not exist', () => {
    expect(findDate('Show 2/30/2023', NOW)).toEqual({ rest: 'Show 2/30/2023' });
    expect(findDate('Show 13/45/2023', NOW).date).toBeUndefined();
  });

  it('reads a month and year, or a year alone', () => {
    expect(findDate('Vulfpeck Sep 2025', NOW)).toMatchObject({ year: '2025', month: 9 });
    expect(findDate('Vulfpeck 9/2025', NOW)).toMatchObject({ year: '2025', month: 9 });
    expect(findDate('Vulfpeck 13/2025', NOW).month).toBeUndefined();
    expect(findDate('Thundercat 2022', NOW)).toMatchObject({ year: '2022' });
    expect(findDate('Thundercat (2022)', NOW)).toMatchObject({ year: '2022' });
    expect(findDate('Thundercat, 2022', NOW).rest.trim()).toBe('Thundercat');
  });

  it('does not mistake a band name for a year', () => {
    expect(findDate('The 1975', NOW)).toEqual({ rest: 'The 1975' });
    expect(findDate('1999', NOW)).toEqual({ rest: '1999' });
    expect(findDate('The 1975, 2023', NOW)).toMatchObject({ year: '2023' });
    expect(findDate('Blink-182', NOW)).toEqual({ rest: 'Blink-182' });
  });

  it('takes the date out of the text', () => {
    expect(findDate('Cory Wong 2/21/2023 The National', NOW).rest.replace(/\s+/g, ' ')).toBe('Cory Wong The National');
  });
});

describe('parseLine', () => {
  it('reads artist, venue, city and state with common separators', () => {
    expect(line('Cory Wong, The National, Richmond, VA, 2/21/2023')).toMatchObject({ artist: 'Cory Wong', venue: 'The National', city: 'Richmond', state: 'VA', date: '2023-02-21' });
    expect(line('2023-02-21 Cory Wong @ The National')).toMatchObject({ artist: 'Cory Wong', venue: 'The National', date: '2023-02-21' });
    expect(line('Vulfpeck — Madison Square Garden — New York NY — Sep 2025')).toMatchObject({ artist: 'Vulfpeck', venue: 'Madison Square Garden', city: 'New York', state: 'NY', year: '2025', month: 9 });
    expect(line('Thundercat\tThe Anthem\tWashington\tDC\t10/28/2025')).toMatchObject({ artist: 'Thundercat', venue: 'The Anthem', city: 'Washington', state: 'DC', date: '2025-10-28' });
    expect(line('Snarky Puppy | The National | 2026')).toMatchObject({ artist: 'Snarky Puppy', venue: 'The National', year: '2026' });
  });

  it('reads an artist alone', () => {
    expect(line('Herbie Hancock')).toEqual({ key: 1, raw: 'Herbie Hancock', artist: 'Herbie Hancock' });
  });

  it('keeps hyphens, slashes and ampersands inside a name', () => {
    expect(line('Blink-182')?.artist).toBe('Blink-182');
    expect(line('Lamb of God / Mastodon 7/28/2024')?.artist).toBe('Lamb of God / Mastodon');
    expect(line('DOMi & JD BECK')?.artist).toBe('DOMi & JD BECK');
    expect(line('Panic! at the Disco')?.artist).toBe('Panic! at the Disco');
    expect(line('AC/DC')?.artist).toBe('AC/DC');
  });

  it('drops list markers', () => {
    expect(line('1. Phish')?.artist).toBe('Phish');
    expect(line('12) Phish')?.artist).toBe('Phish');
    expect(line('- Phish')?.artist).toBe('Phish');
    expect(line('• Phish')?.artist).toBe('Phish');
    expect(line('[x] Phish')?.artist).toBe('Phish');
  });

  it('keeps the line as typed', () => {
    expect(line('  - Phish, 10/6/2026  ')?.raw).toBe('- Phish, 10/6/2026');
  });

  it('returns null when there is no artist', () => {
    expect(line('2/21/2023')).toBeNull();
    expect(line('   ')).toBeNull();
    expect(line('-')).toBeNull();
  });
});

describe('parsePasted', () => {
  it('reads one show per line and numbers them by line', () => {
    const { rows, skipped, truncated } = parsePasted('Cory Wong 2/21/2023\n\n10/8/2024\nBEAT, Altria Theater, 10/8/2024\r\nThe Armed', NOW);
    expect(rows.map((r) => [r.key, r.artist, r.date])).toEqual([[1, 'Cory Wong', '2023-02-21'], [4, 'BEAT', '2024-10-08'], [5, 'The Armed', undefined]]);
    expect(skipped).toEqual(['10/8/2024']);
    expect(truncated).toBe(false);
  });

  it('cuts a list that is too long and says so', () => {
    const many = Array.from({ length: MAX_ROWS + 5 }, (_, i) => `Band ${i}`).join('\n');
    const { rows, truncated } = parsePasted(many, NOW);
    expect(rows).toHaveLength(MAX_ROWS);
    expect(truncated).toBe(true);
  });

  it('copes with an empty paste', () => {
    expect(parsePasted('', NOW)).toEqual({ rows: [], skipped: [], truncated: false });
  });
});

describe('parseTable', () => {
  it('reads comma-separated text with quoted cells', () => {
    expect(parseTable('Artist,Venue,Date\n"Earth, Wind & Fire","The ""Big"" Room",2/3/2023\n')).toEqual([
      ['Artist', 'Venue', 'Date'],
      ['Earth, Wind & Fire', 'The "Big" Room', '2/3/2023'],
    ]);
  });

  it('detects tabs and semicolons', () => {
    expect(parseTable('Artist\tDate\nPhish\t10/6/2026')).toEqual([['Artist', 'Date'], ['Phish', '10/6/2026']]);
    expect(parseTable('Artist;Date\nPhish;10/6/2026')).toEqual([['Artist', 'Date'], ['Phish', '10/6/2026']]);
  });

  it('drops empty rows and handles Windows line endings and line breaks inside quotes', () => {
    expect(parseTable('a,b\r\n\r\n"line one\nline two",c\r\n,,\r\n')).toEqual([['a', 'b'], ['line one\nline two', 'c']]);
  });
});

describe('columns', () => {
  it('recognises a heading row', () => {
    expect(looksLikeHeader(['Artist', 'Genre', 'Date'])).toBe(true);
    expect(looksLikeHeader(['Cory Wong', 'Funk', '2/21/2023'])).toBe(false);
  });

  it('guesses columns from headings, whatever the order', () => {
    expect(guessColumns(['Date', 'Band', 'Where', 'City', 'ST', 'Genre', 'Went with'])).toEqual({ date: 0, artist: 1, venue: 2, city: 3, state: 4, genre: 5, companions: 6 });
    expect(guessColumns(['Artist', 'Notes'])).toMatchObject({ artist: 0, date: -1, venue: -1 });
  });

  it('with no headings, takes the first column as the artist and finds the date column', () => {
    expect(guessColumns(['Cory Wong', 'Funk', '2/21/2023'])).toMatchObject({ artist: 0, date: 2, venue: -1 });
  });
});

describe('rowsFromTable', () => {
  const table = parseTable('Artist,Genre,Date,Venue,City,State,With\nCory Wong,Funk,2/21/2023,The National,Richmond,va,"Jordan, Friends"\n,Jazz,3/1/2023,,,,\nThundercat,Experimental,2022,The National,Richmond,VA,Jamie & Jules\n');
  const columns = guessColumns(table[0]);

  it('maps cells to fields', () => {
    const { rows, skipped } = rowsFromTable(table, columns, true, NOW);
    expect(rows).toEqual([
      { key: 2, raw: 'Cory Wong, Funk, 2/21/2023, The National, Richmond, va, Jordan, Friends', artist: 'Cory Wong', date: '2023-02-21', venue: 'The National', city: 'Richmond', state: 'VA', genre: 'Funk', companions: ['Jordan', 'Friends'] },
      { key: 4, raw: 'Thundercat, Experimental, 2022, The National, Richmond, VA, Jamie & Jules', artist: 'Thundercat', year: '2022', venue: 'The National', city: 'Richmond', state: 'VA', genre: 'Experimental', companions: ['Jamie', 'Jules'] },
    ]);
    expect(skipped).toEqual(['Jazz, 3/1/2023']);
  });

  it('keeps the first row when there are no headings', () => {
    const plain = parseTable('Phish,10/6/2026\nBTS,8/10/2026');
    const { rows } = rowsFromTable(plain, guessColumns(plain[0]), false, NOW);
    expect(rows.map((r) => [r.key, r.artist, r.date])).toEqual([[1, 'Phish', '2026-10-06'], [2, 'BTS', '2026-08-10']]);
  });

  it('leaves out fields whose column is not chosen', () => {
    const { rows } = rowsFromTable(table, { ...columns, venue: -1, companions: -1 }, true, NOW);
    expect(rows[0]).not.toHaveProperty('venue');
    expect(rows[0]).not.toHaveProperty('companions');
  });
});
