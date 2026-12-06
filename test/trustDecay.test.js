import { describe, test, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { decayTrust } from '../src/checks/trust.js';

const db = vi.hoisted(() => ({ listRules: vi.fn(), listRuleEvents: vi.fn(), addRuleEventOnce: vi.fn(), updateRule: vi.fn() }));
vi.mock('../src/db/rules.js', () => db);
const { trustDecay } = await import('../src/triggers/trustDecay.js');

test('decayTrust steps, floors at 0 and flags stale below 0.3', () => {
  expect(decayTrust(0.8, 1)).toEqual({ trust: 0.75, stale: false });
  expect(decayTrust(0.32, 1)).toEqual({ trust: 0.27, stale: true });
  expect(decayTrust(0.1, 5)).toEqual({ trust: 0, stale: true });
  expect(decayTrust(0.8, 0)).toEqual({ trust: 0.8, stale: false });
  expect(decayTrust(0.35, 1)).toEqual({ trust: 0.3, stale: false });
  expect(decayTrust(0.3, 1)).toEqual({ trust: 0.25, stale: true });
});

describe('trustDecay', () => {
  let events;
  beforeEach(() => {
    vi.resetAllMocks();
    events = [{ id: 'a1', type: 'acknowledged' }, { id: 'h1', type: 'hit' }];
    db.listRules.mockImplementation(async ({ status }) => (status === 'approved' ? [{ id: 'r1', trust: 0.8 }] : []));
    db.listRuleEvents.mockImplementation(async () => events);
    db.addRuleEventOnce.mockImplementation(async (e) => void events.push({ id: `m-${e.ref}`, type: e.type, ref: e.ref }));
  });

  test('counts each acknowledged event once across runs', async () => {
    await trustDecay();
    expect(db.addRuleEventOnce).toHaveBeenCalledWith({ ruleId: 'r1', type: 'trust_decay', actorType: 'system', ref: 'a1' });
    expect(db.updateRule).toHaveBeenCalledExactlyOnceWith('r1', { trust: 0.75 });
    vi.clearAllMocks();
    await trustDecay();
    expect(db.addRuleEventOnce).not.toHaveBeenCalled();
    expect(db.updateRule).not.toHaveBeenCalled();
  });

  test('only reads approved rules', async () => {
    await trustDecay();
    expect(db.listRules).toHaveBeenCalledExactlyOnceWith({ status: 'approved' });
    expect(db.updateRule.mock.calls.map((c) => c[0])).toEqual(['r1']);
  });

  test('sets stale below the threshold and moves on after an error', async () => {
    db.listRules.mockResolvedValue([{ id: 'bad', trust: 0.8 }, { id: 'r1', trust: 0.32 }]);
    db.listRuleEvents.mockImplementation(async (id) => {
      if (id === 'bad') throw new Error('boom');
      return events;
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await trustDecay();
    expect(db.updateRule).toHaveBeenCalledExactlyOnceWith('r1', { trust: 0.27, status: 'stale' });
  });
});

test('manifest schedules trustDecay daily', () => {
  expect(readFileSync('manifest.yml', 'utf8')).toMatch(
    /scheduledTrigger:\n\s+- key: trust-decay-daily\n\s+function: trustDecay\n\s+interval: day\n[\s\S]*- key: trustDecay\n\s+handler: index\.trustDecay/,
  );
});
