import { describe, it, expect } from 'vitest';
import { validateRule } from '../src/checks/validateRule.js';

const base = { title: 'T', why: 'W', paths: ['src/**'], action: 'warn' };
const fields = (r) => r.errors.map((e) => e.field);

describe('validateRule', () => {
  it('accepts a valid rule, trims, defaults and drops unknown keys', () => {
    const r = validateRule({ ...base, title: '  T ', extra: 1 });
    expect(r).toEqual({
      ok: true,
      rule: { title: 'T', why: 'W', paths: ['src/**'], mustContain: [], mustNotContain: [], action: 'warn' },
    });
  });

  it('collects every error at once', () => {
    const r = validateRule({ title: ' ', why: '', paths: [], action: 'stop' });
    expect(r.ok).toBe(false);
    expect(fields(r)).toEqual(['title', 'why', 'paths', 'action']);
    expect(r.errors.at(-1).message).toBe('action: must be "warn" or "block"');
  });

  it('caps title and why length', () => {
    expect(fields(validateRule({ ...base, title: 'x'.repeat(201) }))).toEqual(['title']);
    expect(fields(validateRule({ ...base, why: 'x'.repeat(5001) }))).toEqual(['why']);
  });

  it('rejects bad globs', () => {
    expect(validateRule({ ...base, paths: ['src/**/{a'] }).errors[0].message).toBe('paths[0]: invalid glob "src/**/{a"');
    expect(fields(validateRule({ ...base, paths: ['ok', 'a]['] }))).toEqual(['paths[1]']);
    expect(fields(validateRule({ ...base, paths: ['{[}]'] }))).toEqual(['paths[0]']);
    expect(fields(validateRule({ ...base, paths: [' '] }))).toEqual(['paths[0]']);
    expect(fields(validateRule({ ...base, paths: ['x'.repeat(301)] }))).toEqual(['paths[0]']);
    expect(validateRule({ ...base, paths: ['src/{a,b}/[ab].js'] }).ok).toBe(true);
  });

  it.each(['(a+)+', '(a*)*', '(.*)+', '(\\w+){2,}', '(?:a+)*', '((a+))?'])('rejects nested quantifier %s', (p) => {
    const r = validateRule({ ...base, mustNotContain: [p] });
    expect(r.errors[0].message).toBe(`mustNotContain[0]: pattern has nested quantifiers "${p}"`);
  });

  it.each(['\\(a+\\)+', '[(]a+', '[(a+)]+', 'console\\.log\\(', '^import .+ from', '(ab)+', '(a{2})+'])('accepts %s', (p) => {
    expect(validateRule({ ...base, mustContain: [p], mustNotContain: [p] }).ok).toBe(true);
  });

  it('rejects non-compiling, empty and over-long patterns', () => {
    const r = validateRule({ ...base, mustContain: ['[', '', 'a'.repeat(201)] });
    expect(fields(r)).toEqual(['mustContain[0]', 'mustContain[1]', 'mustContain[2]']);
    expect(fields(validateRule({ ...base, mustContain: 'x' }))).toEqual(['mustContain']);
  });

  it('trims patterns and rejects whitespace-only ones', () => {
    expect(validateRule({ ...base, mustContain: [' a '] }).rule.mustContain).toEqual(['a']);
    expect(fields(validateRule({ ...base, mustContain: ['   '] }))).toEqual(['mustContain[0]']);
  });
});
