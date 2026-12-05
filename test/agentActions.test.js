import { beforeEach, expect, test, vi } from 'vitest';

const db = vi.hoisted(() => ({
  createRule: vi.fn(), updateRule: vi.fn(), getRuleByCode: vi.fn(), getRuleById: vi.fn(), listRules: vi.fn(), listSourceRefs: vi.fn(),
}));
const requestJira = vi.hoisted(() => vi.fn());
vi.mock('../src/db/rules.js', () => db);
vi.mock('@forge/api', () => ({ default: { asUser: () => ({ requestJira }) }, route: (s, ...v) => s.reduce((a, p, i) => a + p + (v[i] ?? ''), '') }));

const { createDraftRule, readLessonSource, explainRule, listLessonSources } = await import('../src/index.js');

const jira = (status, body = {}) => ({ status, ok: status < 300, json: async () => body });
const good = { title: 'Retries reuse key', why: 'INC-1 double charge', paths: 'payments/**', mustContain: 'Idempotency-Key', sourceRefs: 'OPS-1, OPS-2' };

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Object.values(db).forEach((f) => f.mockReset());
  requestJira.mockReset();
  db.createRule.mockImplementation(async (r) => ({ ...r, id: 'x' }));
});

test('create-draft-rule stores draft even when payload says approved, never updates', async () => {
  const r = await createDraftRule({ ...good, status: 'approved', approvedBy: 'me' });
  expect(r.rule.status).toBe('draft');
  const saved = db.createRule.mock.calls[0][0];
  expect(saved).toMatchObject({ status: 'draft', createdBy: 'agent', sources: [{ sourceType: 'jira', sourceRef: 'OPS-1' }, { sourceType: 'jira', sourceRef: 'OPS-2' }] });
  expect(saved.check.action).toBe('warn');
  expect(saved).not.toHaveProperty('approvedBy');
  expect(db.updateRule).not.toHaveBeenCalled();
});

test('create-draft-rule returns readable validation errors', async () => {
  const r = await createDraftRule({ ...good, title: '', sourceRefs: 'not a key', action: 'nuke' });
  expect(r.message).toMatch(/^Rule not saved\. .*sourceRefs.*title.*action/);
  expect(r.errors.length).toBeGreaterThanOrEqual(3);
  expect(db.createRule).not.toHaveBeenCalled();
});

test('read-lesson-source rejects invalid key and handles 404', async () => {
  expect((await readLessonSource({ sourceRef: 'ops-1; drop' })).error).toMatch(/issue key/);
  expect(requestJira).not.toHaveBeenCalled();
  requestJira.mockResolvedValue(jira(404));
  expect((await readLessonSource({ sourceRef: 'OPS-9' })).error).toMatch(/OPS-9 was not found/);
});

test('read-lesson-source flattens ADF', async () => {
  requestJira.mockResolvedValue(jira(200, { fields: { summary: 's', description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'b' }] }] } } }));
  expect(await readLessonSource({ sourceRef: 'OPS-1' })).toEqual({ sourceRef: 'OPS-1', summary: 's', text: 'a\nb' });
});

test('explain-rule unknown code', async () => {
  db.getRuleByCode.mockResolvedValue(null);
  expect(await explainRule({ ruleCode: 'PF-NOPE' })).toEqual({ error: 'No rule with code PF-NOPE.' });
  expect(await explainRule({ ruleCode: "x' OR 1" })).toEqual({ error: "No rule with code x' OR 1." });
});

test('list-lesson-sources drops already-drafted keys and falls back on 400', async () => {
  requestJira.mockResolvedValueOnce(jira(400)).mockResolvedValueOnce(jira(200, { issues: [{ key: 'OPS-1', fields: { summary: 'a' } }, { key: 'OPS-2', fields: { summary: 'b' } }] }));
  db.listSourceRefs.mockResolvedValue(['OPS-1']);
  expect(await listLessonSources({})).toEqual({ sources: [{ sourceRef: 'OPS-2', summary: 'b' }] });
  expect(requestJira).toHaveBeenCalledTimes(2);
});

test('list-lesson-sources handles Jira errors and bad since', async () => {
  expect((await listLessonSources({ since: 'yesterday' })).error).toMatch(/since/);
  requestJira.mockResolvedValue(jira(500));
  expect(await listLessonSources({})).toEqual({ error: 'Jira search failed (500).' });
  requestJira.mockRejectedValue(new Error('net'));
  expect((await listLessonSources({})).error).toMatch(/Could not search Jira/);
});
