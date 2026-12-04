// App Check on the functions: one switch in functions/shared.js, and every callable function wired
// to it, so a new function can't be added without it.

import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shared = require('../../functions/shared.js') as any;
const dir = new URL('../../functions/', import.meta.url).pathname;

describe('App Check on the functions', () => {
  it('has one known mode, and enforces only in "enforce" mode', () => {
    expect(['monitor', 'enforce']).toContain(shared.APP_CHECK_MODE);
    expect(shared.APP_CHECK.enforceAppCheck).toBe(shared.APP_CHECK_MODE === 'enforce' && process.env.FUNCTIONS_EMULATOR !== 'true');
  });

  it('is part of every callable function', () => {
    const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
    let callables = 0;
    for (const file of files) {
      const source = readFileSync(dir + file, 'utf8');
      const calls = source.match(/onCall\(\s*\{[^}]*\}/g) ?? [];
      callables += calls.length;
      for (const call of calls) expect(call, `${file}: ${call.slice(0, 60)}`).toContain('...APP_CHECK');
      const notes = source.match(/noteAppCheck\(request, "/g) ?? [];
      expect(notes.length, `${file} notes each call`).toBe(calls.length);
    }
    expect(callables).toBeGreaterThanOrEqual(9);
  });
});
