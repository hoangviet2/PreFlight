import { expect, test } from 'vitest';
import { computeNearMisses } from '../src/checks/nearMiss.js';

const W = { since: '2026-01-01 00:00:00', until: '2026-12-31 00:00:00' };
const ev = (type, commit, min, extra = {}) => ({
  ruleId: 'r1',
  type,
  actorType: 'system',
  ref: `{repo}/pr/7@${commit}`,
  createdAt: `2026-06-01 10:${String(min).padStart(2, '0')}:00`,
  ...extra,
});

test('empty input', () => {
  expect(computeNearMisses([], W)).toEqual({ total: 0, human: 0, ai: 0, recent: [] });
});

test('hit at A then pass at B is one human near miss', () => {
  const r = computeNearMisses([ev('shown', 'A', 1), ev('hit', 'A', 1), ev('shown', 'B', 2)], W);
  expect(r).toMatchObject({ total: 1, human: 1, ai: 0 });
  expect(r.recent).toEqual([{ ruleId: 'r1', kind: 'human', ref: '{repo}/pr/7@B', at: '2026-06-01T10:02:00.000Z' }]);
});

test('still hitting at B is not a near miss', () => {
  const r = computeNearMisses([ev('shown', 'A', 1), ev('hit', 'A', 1), ev('shown', 'B', 2), ev('hit', 'B', 2)], W);
  expect(r.total).toBe(0);
});

test('same-commit reload is not a near miss', () => {
  const r = computeNearMisses([ev('shown', 'A', 1), ev('hit', 'A', 1), ev('shown', 'A', 3), ev('hit', 'A', 3)], W);
  expect(r.total).toBe(0);
});

test('near miss outside the window is not counted', () => {
  const r = computeNearMisses([ev('hit', 'A', 1), ev('shown', 'B', 2)], { since: '2026-07-01 00:00:00', until: W.until });
  expect(r.total).toBe(0);
});

test('AI near_miss events count as ai', () => {
  const r = computeNearMisses([ev('near_miss', 'X', 1, { actorType: 'ai' }), ev('near_miss', 'Y', 2, { actorType: 'ai' })], W);
  expect(r).toMatchObject({ total: 2, human: 0, ai: 2 });
  expect(r.recent[0].kind).toBe('ai');
});

test('stored pass_after_hit plus derived pass on the same rule+PR counts once', () => {
  const r = computeNearMisses([ev('hit', 'A', 1), ev('shown', 'B', 2), ev('pass_after_hit', 'B', 2)], W);
  expect(r).toMatchObject({ total: 1, human: 1 });
});

test('recent is capped at 10, newest first', () => {
  const events = Array.from({ length: 12 }, (_, i) => ev('near_miss', `c${i}`, i, { actorType: 'ai' }));
  const r = computeNearMisses(events, W);
  expect(r.total).toBe(12);
  expect(r.recent).toHaveLength(10);
  expect(r.recent[0].ref).toBe('{repo}/pr/7@c11');
  expect(r.recent[9].ref).toBe('{repo}/pr/7@c2');
});
