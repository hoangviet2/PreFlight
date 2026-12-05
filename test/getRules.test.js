import { test, expect } from 'vitest';
import { getRules } from '../src/index.js';

test.each([[undefined], [{ files: 'src/a.js' }]])('getRules(%o) returns the fixed rule', async (input) => {
  const r = await getRules(input);
  for (const k of ['rule', 'why', 'owner', 'check']) expect(r[k]).toBeTruthy();
  expect(Array.isArray(r.sources)).toBe(true);
});
