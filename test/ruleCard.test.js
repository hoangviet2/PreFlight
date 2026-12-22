import { expect, test, vi } from 'vitest';

vi.mock('@forge/react', () => ({ xcss: (s) => s, Box: 'Box', Button: 'Button', Heading: 'Heading', Inline: 'Inline', Link: 'Link', Lozenge: 'Lozenge', Stack: 'Stack', Text: 'Text', User: 'User' }));
const { formatRule, RuleCard } = await import('../src/shared/RuleCard.jsx');

test('formatRule tolerates missing owner, sources and trust', () => {
  const f = formatRule({ code: 'PF-1', title: 'T', status: 'draft', check: { action: 'warn' } });
  expect(f).toMatchObject({ title: 'PF-1 · T', owner: null, sources: [], trust: '—', approvedAt: null });
  expect(() => formatRule(null)).not.toThrow();
  expect(formatRule({ status: 'approved', approvedBy: 'a', approvedAt: 'now' })).toMatchObject({ approvedBy: 'a', approvedAt: 'now' });
});

test('RuleCard without related work renders the same as before', () => {
  const rule = { code: 'PF-1', title: 'T', status: 'draft' };
  const base = JSON.stringify(RuleCard({ rule }));
  expect(JSON.stringify(RuleCard({ rule, related: [] }))).toBe(base);
  expect(JSON.stringify(RuleCard({ rule, related: [{ key: 'PR', summary: 'Fix', url: 'https://x' }] }))).toContain('Related work');
});

test('RuleCard shows near misses, — while unknown, and no row when not passed', () => {
  const rule = { code: 'PF-1', title: 'T', status: 'draft' };
  expect(JSON.stringify(RuleCard({ rule, nearMisses: 3 }))).toMatch(/"Near misses".*"3"/);
  expect(JSON.stringify(RuleCard({ rule, nearMisses: null }))).toMatch(/"Near misses".*"—"/);
  expect(JSON.stringify(RuleCard({ rule }))).not.toContain('Near misses');
});

test('formatRule check line is sentence case and leaves out empty lists', () => {
  const check = (c) => formatRule({ check: c }).check;
  expect(check({ action: 'block', must_contain: ['a'], must_not_contain: [] })).toBe('Block · Must contain: a');
  expect(check({ action: 'warn', must_contain: ['a', 'b'], must_not_contain: ['c'] })).toBe('Warn · Must contain: a, b · Must not contain: c');
  expect(check({ action: 'warn', must_not_contain: ['c'] })).toBe('Warn · Must not contain: c');
  expect(check({ action: 'warn', must_contain: [], must_not_contain: [] })).toBe('Warn');
  expect(check({ must_contain: ['a'] })).toBe('— · Must contain: a');
});

test('RuleCard status lozenge is sentence case', () => {
  for (const [status, label] of [['draft', 'Draft'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['stale', 'Stale']]) {
    expect(JSON.stringify(RuleCard({ rule: { status } }))).toContain(`"children":"${label}"`);
  }
});

test('RuleCard with an outcome leads with the result and keeps a pass to one line', () => {
  const rule = { code: 'PF-1', title: 'T', status: 'approved', why: 'Because', sources: [{ sourceType: 'jira', sourceRef: 'INC-1' }] };
  const render = (outcome) => JSON.stringify(RuleCard({ rule, outcome, reasons: ['a.js is missing "x"'] }));
  const pass = render('PASS');
  expect(pass).toContain('"children":"Pass"');
  expect(pass).toContain('PF-1 · T');
  expect(pass).not.toMatch(/Because|INC-1|Rule details|is missing|Approved/);
  const fail = render('FAIL');
  expect(fail).toMatch(/"children":"Fail".*a\.js is missing.*Because.*jira: INC-1/);
  expect(fail).not.toContain('"children":"Approved"');
});
