import { expect, test, vi } from 'vitest';

vi.mock('@forge/react', () => ({ xcss: (s) => s }));
const { formatRule } = await import('../src/shared/RuleCard.jsx');

test('formatRule tolerates missing owner, sources and trust', () => {
  const f = formatRule({ code: 'PF-1', title: 'T', status: 'draft', check: { action: 'warn' } });
  expect(f).toMatchObject({ title: 'PF-1 · T', owner: null, sources: [], trust: '—', approvedAt: null });
  expect(() => formatRule(null)).not.toThrow();
  expect(formatRule({ status: 'approved', approvedBy: 'a', approvedAt: 'now' })).toMatchObject({ approvedBy: 'a', approvedAt: 'now' });
});
