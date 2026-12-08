import { beforeEach, expect, test, vi } from 'vitest';

const db = vi.hoisted(() => ({ listRules: vi.fn(), getRuleById: vi.fn() }));
vi.mock('../src/db/rules.js', () => db);

const { getRules } = await import('../src/index.js');

const rule = (id, glob) => ({
  id, code: `R-${id}`, title: `t${id}`, why: `w${id}`, check: { files: glob }, ownerAccount: `acc${id}`,
  targets: [{ pathGlob: glob, service: null }], sources: [{ sourceType: 'manual', sourceRef: 'x', url: null }],
});
const A = rule(1, 'migrations/**');
const B = rule(2, 'docs/**');

beforeEach(() => {
  db.listRules.mockReset().mockResolvedValue([{ id: 1 }, { id: 2 }]);
  db.getRuleById.mockReset().mockImplementation(async (id) => ({ 1: A, 2: B })[id]);
});

test.each([
  ['missing', {}],
  ['empty', { files: '' }],
  ['only commas', { files: ' , ,' }],
  ['non-string', { files: 5 }],
  ['too long', { files: 'a'.repeat(4001) }],
  ['101 paths', { files: Array.from({ length: 101 }, (_, i) => `f${i}.js`).join(',') }],
  ['absolute', { files: '/abs' }],
  ['backslash', { files: '\\abs' }],
  ['drive letter', { files: 'C:/x.js' }],
  ['dotdot', { files: '../etc/passwd' }],
  ['inner dotdot', { files: 'src/../x.js' }],
])('rejects %s', async (_, payload) => {
  const r = await getRules(payload);
  expect(typeof r.error).toBe('string');
  expect(r.rules).toEqual([]);
  expect(db.listRules).not.toHaveBeenCalled();
});

test('trims, drops empties, returns only matching approved rules', async () => {
  const r = await getRules({ files: ' migrations/001.sql, ,src/a.js' });
  expect(db.listRules).toHaveBeenCalledWith({ status: 'approved' });
  expect(r).toEqual({
    rules: [{ code: 'R-1', title: 't1', why: 'w1', check: A.check, sources: A.sources, owner: 'acc1', matchedFiles: ['migrations/001.sql'] }],
  });
});

test('a retired (stale) rule is absent: only approved rules are listed', async () => {
  const stale = { ...rule(3, 'migrations/**'), status: 'stale' };
  db.listRules.mockImplementation(async ({ status } = {}) => [{ id: 1, status: 'approved' }, { id: 3, status: 'stale' }].filter((r) => !status || r.status === status));
  db.getRuleById.mockImplementation(async (id) => ({ 1: A, 3: stale })[id]);
  const r = await getRules({ files: 'migrations/001.sql' });
  expect(db.listRules).toHaveBeenCalledWith({ status: 'approved' });
  expect(r.rules.map((x) => x.code)).toEqual(['R-1']);
});

test('no match returns message', async () => {
  expect(await getRules({ files: 'src/a.js' })).toEqual({ rules: [], message: 'No approved rules match these files.' });
});

test('DB failure returns unavailable message', async () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  db.listRules.mockRejectedValue(new Error('boom'));
  expect(await getRules({ files: 'a.js' })).toEqual({ error: 'Preflight rules are unavailable right now. Try again later.', rules: [] });
  expect(spy).toHaveBeenCalled();
});
