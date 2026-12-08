import { beforeEach, describe, expect, test, vi } from 'vitest';

const calls = [];
let rowsQueue = [];
const enqueued = [];

vi.mock('@forge/sql', () => ({
  sql: {
    prepare: (statement) => ({
      bindParams(...params) {
        calls.push({ statement, params });
        return this;
      },
      execute: async () => {
        const rows = rowsQueue.shift() ?? [];
        if (rows instanceof Error) throw rows;
        return { rows };
      },
    }),
  },
  migrationRunner: {
    enqueue(name, ddl) {
      enqueued.push({ name, ddl });
      return this;
    },
    run: async () => [],
  },
}));

const rules = await import('../src/db/rules.js');
const { runMigrations } = await import('../src/db/migrations.js');

const ruleRow = {
  id: 'r1',
  code: 'X-1',
  title: 't',
  why: 'w',
  owner_account: null,
  status: 'draft',
  check_json: '{"files":["**/*.js"]}',
  trust: '0.80',
  created_by: 'human',
  created_at: '2026-01-01 00:00:00',
  approved_by: null,
  approved_at: null,
  is_demo: 0,
};

beforeEach(() => {
  calls.length = 0;
  enqueued.length = 0;
  rowsQueue = [];
});

describe('rules', () => {
  test('createRule binds hostile values as params and inserts targets and sources', async () => {
    const title = "'; DROP TABLE rules; --";
    rowsQueue = [[], [], [], [{ ...ruleRow, title }], [{ path_glob: 'a/**', service: null }], []];
    const rule = await rules.createRule({
      code: 'X-1',
      title,
      why: 'w',
      check: { files: ['**/*.js'] },
      createdBy: 'human',
      targets: [{ pathGlob: 'a/**' }],
      sources: [{ sourceType: 'manual', sourceRef: 'ref' }],
    });
    for (const c of calls) expect(c.statement).not.toContain('DROP TABLE');
    expect(calls[0].statement).toMatch(/^INSERT INTO rules \(.*\) VALUES \((\?, )+\?\)$/);
    expect(calls[0].params).toContain(title);
    expect(calls[1].statement).toContain('INSERT INTO rule_targets');
    expect(calls[2].statement).toContain('INSERT INTO rule_sources');
    expect(rule.title).toBe(title);
    expect(rule.targets).toEqual([{ pathGlob: 'a/**', service: null }]);
  });

  const draft = { title: 't', why: 'w', check: { files: [] }, createdBy: 'agent' };
  const insertedCodes = () => calls.filter((c) => c.statement.startsWith('INSERT INTO rules')).map((c) => c.params[1]);
  const dup = () => new Error("Duplicate entry 'PF-12' for key 'code'");

  test('createRule numbers codes PF-12 on an empty table, then max + 1 ignoring legacy codes', async () => {
    await rules.createRule(draft);
    expect(calls[0].statement).toBe("SELECT code FROM rules WHERE code LIKE 'PF-%'");
    expect(insertedCodes()).toEqual(['PF-12']);
    calls.length = 0;
    rowsQueue = [[{ code: 'PF-7' }, { code: 'PF-15' }, { code: 'PF-ABC123' }, { code: 'PF-123456' }]];
    await rules.createRule(draft);
    expect(insertedCodes()).toEqual(['PF-16']);
  });

  test('createRule keeps a caller-supplied code', async () => {
    await rules.createRule({ ...draft, code: 'PF-7' });
    expect(calls[0].statement).toMatch(/^INSERT INTO rules/);
    expect(insertedCodes()).toEqual(['PF-7']);
  });

  test('createRule retries a duplicate code with a recomputed code, and gives up after 3 attempts', async () => {
    rowsQueue = [[], dup(), [{ code: 'PF-12' }]];
    await rules.createRule(draft);
    expect(insertedCodes()).toEqual(['PF-12', 'PF-13']);
    calls.length = 0;
    rowsQueue = [[], dup(), [], dup(), [], dup()];
    await expect(rules.createRule(draft)).rejects.toThrow(/Duplicate/);
    expect(insertedCodes()).toHaveLength(3);
  });

  test('getRuleById maps rows to a rule object, or returns null', async () => {
    rowsQueue = [[ruleRow], [], [{ source_type: 'incident', source_ref: 'PAY-1', url: null }]];
    const rule = await rules.getRuleById('r1');
    expect(rule).toMatchObject({ ownerAccount: null, check: { files: ['**/*.js'] }, trust: 0.8, isDemo: false });
    expect(rule.sources).toEqual([{ sourceType: 'incident', sourceRef: 'PAY-1', url: null }]);
    expect(calls[0].params).toEqual(['r1']);
    rowsQueue = [[]];
    expect(await rules.getRuleById('missing')).toBeNull();
  });

  test('listRules filters by status only when given', async () => {
    rowsQueue = [[ruleRow]];
    expect(await rules.listRules({ status: 'approved' })).toHaveLength(1);
    expect(calls[0].statement).toContain('WHERE status = ?');
    expect(calls[0].params).toEqual(['approved']);
    await rules.listRules();
    expect(calls[1].statement).not.toContain('WHERE');
  });

  test('updateRule sets whitelisted columns and rejects unknown fields', async () => {
    rowsQueue = [[], [ruleRow], [], []];
    await rules.updateRule('r1', { status: 'approved', check: { files: [] } });
    expect(calls[0].statement).toBe('UPDATE rules SET status = ?, check_json = ? WHERE id = ?');
    expect(calls[0].params).toEqual(['approved', '{"files":[]}', 'r1']);
    calls.length = 0;
    await expect(rules.updateRule('r1', { notAColumn: 1 })).rejects.toThrow('notAColumn');
    expect(calls).toHaveLength(0);
  });

  test('addRuleEvent and listRuleEvents', async () => {
    const event = await rules.addRuleEvent({ ruleId: 'r1', type: 'hit', actorType: 'system' });
    expect(event.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(calls[0].params.slice(1, 4)).toEqual(['r1', 'hit', 'system']);
    rowsQueue = [[{ id: 'e1', rule_id: 'r1', type: 'hit', actor_type: 'system', created_at: 'x' }]];
    const events = await rules.listRuleEvents('r1');
    expect(events[0]).toMatchObject({ id: 'e1', ruleId: 'r1', actorType: 'system' });
    expect(calls[1].params).toEqual(['r1']);
  });

  test('addRuleEventOnce skips the INSERT for a duplicate (rule_id, type, ref)', async () => {
    const e = { ruleId: 'r1', type: 'hit', actorType: 'system', ref: '{repo}/pr/7@abc' };
    rowsQueue = [[{ id: 'e1' }]];
    expect(await rules.addRuleEventOnce(e)).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toEqual(['r1', 'hit', '{repo}/pr/7@abc']);
    calls.length = 0;
    expect(await rules.addRuleEventOnce(e)).toBe(true);
    expect(calls[1].statement).toMatch(/^INSERT INTO rule_events/);
  });

  test('getRuleByCode binds the code as a parameter', async () => {
    rowsQueue = [[ruleRow]];
    const code = "X-1' OR '1'='1";
    expect((await rules.getRuleByCode(code)).id).toBe('r1');
    expect(calls[0]).toEqual({ statement: 'SELECT * FROM rules WHERE code = ?', params: [code] });
  });
});

test('runMigrations enqueues all five tables with stable names, twice without error', async () => {
  await runMigrations();
  const first = enqueued.map((e) => e.name);
  expect(first).toHaveLength(5);
  for (const t of ['rules', 'rule_targets', 'rule_sources', 'rule_events', 'lesson_sources']) {
    expect(enqueued.some((e) => e.ddl.includes(`CREATE TABLE IF NOT EXISTS ${t} (`))).toBe(true);
  }
  enqueued.length = 0;
  await expect(runMigrations()).resolves.toBeDefined();
  expect(enqueued.map((e) => e.name)).toEqual(first);
});

test('deleteDemoRules deletes child rows then rules, scoped to is_demo', async () => {
  calls.length = 0;
  await rules.deleteDemoRules();
  expect(calls.map((c) => c.statement.split(' WHERE')[0])).toEqual([
    'DELETE FROM rule_targets',
    'DELETE FROM rule_sources',
    'DELETE FROM rule_events',
    'DELETE FROM rules',
  ]);
  for (const c of calls) {
    expect(c.statement).toMatch(/is_demo = \?/);
    expect(c.params).toEqual([true]);
  }
});
