import { describe, expect, it } from 'vitest';
import { crc32, zipBytes } from './zip';

const text = (s: string): Uint8Array => new TextEncoder().encode(s);

/** Read a stored zip back, the way an unzip tool would: from the directory at the end. */
function readZip(bytes: Uint8Array): { name: string; data: Uint8Array }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files: { name: string; data: Uint8Array }[] = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const localNameLength = view.getUint16(local + 26, true);
    const data = bytes.subarray(local + 30 + localNameLength, local + 30 + localNameLength + size);
    expect(crc32(data)).toBe(crc);
    files.push({ name, data });
    at += 46 + nameLength;
  }
  return files;
}

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32(text('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
});

describe('zipBytes', () => {
  it('holds every file, in order, byte for byte', () => {
    const files = [
      { name: 'showbook-wrapped-2026-01.png', data: new Uint8Array([137, 80, 78, 71, 0, 255, 1, 2]) },
      { name: 'descriptions.txt', data: text('1. My year in live music.\n') },
      { name: 'empty.txt', data: new Uint8Array() },
    ];
    const back = readZip(zipBytes(files));
    expect(back.map((f) => f.name)).toEqual(files.map((f) => f.name));
    back.forEach((f, i) => expect(Array.from(f.data)).toEqual(Array.from(files[i].data)));
  });

  it('keeps names that are not plain ASCII', () => {
    expect(readZip(zipBytes([{ name: 'révéler-2026.txt', data: text('x') }]))[0].name).toBe('révéler-2026.txt');
  });

  it('makes a valid empty archive', () => {
    const bytes = zipBytes([]);
    expect(bytes).toHaveLength(22);
    expect(readZip(bytes)).toEqual([]);
  });
});
