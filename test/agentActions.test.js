import { beforeEach, expect, test, vi } from 'vitest';

const db = vi.hoisted(() => ({
  createRule: vi.fn(), updateRule: vi.fn(), getRuleByCode: vi.fn(), getRuleById: vi.fn(), listRules: vi.fn(), listSourceRefs: vi.fn(), addRuleEvent: vi.fn(),
}));
const requestJira = vi.hoisted(() => vi.fn());
const requestConfluence = vi.hoisted(() => vi.fn());
vi.mock('../src/db/rules.js', () => db);
vi.mock('@forge/api', () => ({ default: { asUser: () => ({ requestJira, requestConfluence }) }, route: (s, ...v) => s.reduce((a, p, i) => a + p + (v[i] ?? ''), '') }));

const { createDraftRule, readLessonSource, explainRule, listLessonSources, proposeRule, reportNearMiss } = await import('../src/index.js');

const jira = (status, body = {}) => ({ status, ok: status < 300, json: async () => body });
const good = { title: 'Retries reuse key', why: 'INC-1 double charge', paths: 'payments/**/retry*.ts', mustContain: 'Idempotency-Key', sourceRefs: 'OPS-1, OPS-2' };

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Object.values(db).forEach((f) => f.mockReset());
  requestJira.mockReset();
  requestConfluence.mockReset();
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

test('create-draft-rule rejects mustContain on a broad glob without saving', async () => {
  for (const paths of ['payments/**', '**/*.ts']) {
    const r = await createDraftRule({ title: 't', why: 'w', paths, mustContain: 'X', sourceRefs: 'OPS-1' });
    expect(r.message).toMatch(/^Rule not saved\..*mustNotContain/);
    expect(r.message).toContain(paths);
  }
  expect(db.createRule).not.toHaveBeenCalled();
});

test('create-draft-rule accepts mustContain on a narrow glob, and mustNotContain on a broad one', async () => {
  expect((await createDraftRule({ title: 't', why: 'w', paths: 'payments/**/retry*.ts', mustContain: 'X', sourceRefs: 'OPS-1' })).rule).toBeTruthy();
  expect((await createDraftRule({ ...good, paths: 'payments/**', mustContain: '', mustNotContain: 'x' })).rule).toBeTruthy();
  expect(db.createRule).toHaveBeenCalledTimes(2);
});

test('create-draft-rule takes the owner from the action context and ignores payload.owner', async () => {
  await createDraftRule({ ...good, owner: 'ari:cloud:identity::user/x' });
  expect(db.createRule.mock.calls[0][0].ownerAccount).toBeNull();
  await createDraftRule({ ...good, context: { accountId: 'acc-1' } });
  expect(db.createRule.mock.calls[1][0].ownerAccount).toBe('acc-1');
  await createDraftRule(good, { principal: { accountId: 'acc-2' } });
  expect(db.createRule.mock.calls[2][0].ownerAccount).toBe('acc-2');
  expect(db.createRule.mock.calls[0][0]).not.toHaveProperty('code');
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

const proposal = { title: 'Retries reuse key', why: 'AI saw a double charge', paths: 'payments/**', sourceRef: 'https://bb/pr/7' };

test('propose-rule stores an ai_proposal draft with no owner, ignoring approval fields', async () => {
  const r = await proposeRule({ ...proposal, status: 'approved', owner: 'acc-1', approvedBy: 'me' });
  const saved = db.createRule.mock.calls[0][0];
  expect(saved).toMatchObject({ status: 'draft', createdBy: 'agent', ownerAccount: null, sources: [{ sourceType: 'ai_proposal', sourceRef: proposal.sourceRef }] });
  expect(saved).not.toHaveProperty('approvedBy');
  expect(r).toEqual({ rule: { code: saved.code, title: proposal.title, status: 'draft' } });
  expect(saved).not.toHaveProperty('code');
});

test('propose-rule rejects bad sourceRef, title or paths without saving', async () => {
  for (const bad of [{ sourceRef: '  ' }, { sourceRef: 'x'.repeat(201) }, { title: '' }, { paths: '' }]) {
    const r = await proposeRule({ ...proposal, ...bad });
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.message).toMatch(/^Rule not saved\./);
  }
  expect(db.createRule).not.toHaveBeenCalled();
});

test('propose-rule returns error when createRule rejects', async () => {
  db.createRule.mockRejectedValue(new Error('db down'));
  expect((await proposeRule(proposal)).error).toMatch(/Could not save/);
});

const miss = { ruleCode: 'PF-ABC123', summary: 'Skipped raw fetch in payments', ref: 'payments/charge.js' };

test('report-near-miss logs an ai near_miss event', async () => {
  db.getRuleByCode.mockResolvedValue({ id: 'r1', code: 'PF-ABC123' });
  expect(await reportNearMiss(miss)).toEqual({ ok: true, message: 'Near miss logged for PF-ABC123.' });
  expect(db.addRuleEvent).toHaveBeenCalledWith({ ruleId: 'r1', type: 'near_miss', actorType: 'ai', detail: miss.summary, ref: miss.ref });
});

test('report-near-miss validates inputs and unknown codes', async () => {
  db.getRuleByCode.mockResolvedValue(null);
  expect((await reportNearMiss(miss)).error).toBe('No rule with code PF-ABC123.');
  for (const bad of [{ ruleCode: "x' OR 1" }, { summary: '' }, { summary: 'x'.repeat(2001) }, { ref: '' }, { ref: 'x'.repeat(201) }]) {
    expect((await reportNearMiss({ ...miss, ...bad })).error).toBeTruthy();
  }
  expect(db.addRuleEvent).not.toHaveBeenCalled();
});

test('report-near-miss returns error when addRuleEvent rejects', async () => {
  db.getRuleByCode.mockResolvedValue({ id: 'r1', code: 'PF-ABC123' });
  db.addRuleEvent.mockRejectedValue(new Error('db down'));
  expect((await reportNearMiss(miss)).error).toMatch(/Could not log/);
});

const page = (id, title, key) => ({ id, title, body: { storage: { value: `<p>Linked issue: <a href="/browse/${key}">${key}</a></p><p>Lesson &amp; more</p>` } } });

test('list-lesson-sources adds postmortem pages and skips ones whose issue is drafted', async () => {
  requestJira.mockResolvedValue(jira(200, { issues: [{ key: 'OPS-2', fields: { summary: 'b' } }] }));
  requestConfluence.mockResolvedValue(jira(200, { results: [page('5', 'PM one', 'OPS-1'), page('6', 'PM two', 'OPS-3')] }));
  db.listSourceRefs.mockResolvedValue(['OPS-1']);
  expect(await listLessonSources({ since: '2026-12-01' })).toEqual({
    sources: [{ sourceRef: 'OPS-2', summary: 'b' }, { sourceRef: 'confluence:6', summary: 'PM two', linkedIssue: 'OPS-3' }],
  });
  expect(decodeURIComponent(requestConfluence.mock.calls[0][0])).toContain('label = "postmortem" AND lastmodified >= "2026-12-01"');
});

test('list-lesson-sources returns Jira sources when Confluence throws', async () => {
  requestJira.mockResolvedValue(jira(200, { issues: [{ key: 'OPS-2', fields: { summary: 'b' } }] }));
  requestConfluence.mockRejectedValue(new Error('scope'));
  db.listSourceRefs.mockResolvedValue([]);
  expect(await listLessonSources({})).toEqual({ sources: [{ sourceRef: 'OPS-2', summary: 'b' }] });
});

test('read-lesson-source reads a page as plain text and rejects bad refs', async () => {
  requestConfluence.mockResolvedValue(jira(200, page('123', 'PM', 'OPS-1')));
  expect(await readLessonSource({ sourceRef: 'confluence:123' })).toEqual({ sourceRef: 'confluence:123', summary: 'PM', text: 'Linked issue: OPS-1\nLesson & more', linkedIssue: 'OPS-1' });
  requestConfluence.mockResolvedValue(jira(200, { title: 'big', body: { storage: { value: `<p>${'x'.repeat(30000)}</p>` } } }));
  expect((await readLessonSource({ sourceRef: 'confluence:1' })).text).toHaveLength(20000);
  requestConfluence.mockResolvedValue(jira(404));
  expect((await readLessonSource({ sourceRef: 'confluence:9' })).error).toMatch(/not found/);
  expect((await readLessonSource({ sourceRef: 'bad' })).error).toMatch(/OPS-12.*confluence:123/);
});
