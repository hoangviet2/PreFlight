import api, { route } from '@forge/api';
import { addRuleEvent, createRule, getRuleByCode, getRuleById, listSourceRefs } from '../db/rules.js';
import { validateRule } from '../checks/validateRule.js';

const RULE_CODE = /^PF-[A-Z0-9-]{1,40}$/i;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;
const PAGE_REF = /^confluence:(\d+)$/;
const ANY_KEY = /[A-Z][A-Z0-9_]+-\d+/;
const MAX_TEXT = 20000;
// Tried in order: sites without an Incident type or Reopened status reject the earlier queries with 400.
const LESSON_JQL = [
  'issuetype = Incident OR (issuetype = Bug AND status changed to Reopened)',
  'issuetype = Bug AND status changed to Reopened',
  'issuetype = Bug',
];

// Last path segment starts with `*`, e.g. `payments/**` or `*.ts`: too broad for mustContain.
const isBroadGlob = (g) => g.split('/').pop().startsWith('*');
const list = (s) => (typeof s === 'string' ? s.split(',').map((x) => x.trim()).filter(Boolean) : []);

function adfText(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  const inner = (node.content ?? []).map(adfText).join('');
  return ['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote', 'rule'].includes(node.type) ? `${inner}\n` : inner;
}

const htmlText = (html = '') =>
  html
    .replace(/<\/(p|h\d|li|tr|pre|blockquote)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
const linkedIssue = (text) => text.match(ANY_KEY)?.[0] ?? null;

async function postmortemSources(since, drafted) {
  try {
    const cql = `type = page AND label = "postmortem"${since ? ` AND lastmodified >= "${since}"` : ''} ORDER BY lastmodified DESC`;
    const res = await api.asUser().requestConfluence(route`/wiki/rest/api/content/search?cql=${cql}&limit=20&expand=body.storage`);
    if (!res.ok) throw new Error(`Confluence search failed (${res.status})`);
    const { results = [] } = await res.json();
    return results
      .map((p) => ({ sourceRef: `confluence:${p.id}`, summary: p.title ?? '', linkedIssue: linkedIssue(htmlText(p.body?.storage?.value)) }))
      .filter((p) => !drafted.has(p.linkedIssue));
  } catch (err) {
    console.error('listLessonSources Confluence search failed', err);
    return [];
  }
}

async function readPage(ref, id) {
  try {
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${id}?body-format=storage`);
    if (res.status === 404 || res.status === 403) return { error: `Page ${ref} was not found or you cannot see it.` };
    if (!res.ok) return { error: `Could not read ${ref} (${res.status}).` };
    const page = await res.json();
    const text = htmlText(page.body?.storage?.value);
    return { sourceRef: ref, summary: page.title ?? '', text: text.trim().slice(0, MAX_TEXT), linkedIssue: linkedIssue(text) };
  } catch (err) {
    console.error('readLessonSource failed', err);
    return { error: `Could not read ${ref} right now. Try again later.` };
  }
}

export const listLessonSources = async (payload) => {
  const since = payload?.since?.trim?.() ?? '';
  if (since && (!/^\d{4}-\d{2}-\d{2}$/.test(since) || Number.isNaN(Date.parse(since)))) {
    return { error: 'since must be a date like 2026-12-01.' };
  }
  try {
    let res;
    for (const base of LESSON_JQL) {
      const jql = `(${base})${since ? ` AND updated >= "${since}"` : ''} ORDER BY updated DESC`;
      res = await api.asUser().requestJira(route`/rest/api/3/search/jql?jql=${jql}&maxResults=20&fields=summary`);
      if (res.status !== 400) break;
    }
    if (!res.ok) return { error: `Jira search failed (${res.status}).` };
    const { issues = [] } = await res.json();
    const drafted = new Set(await listSourceRefs());
    const sources = issues.filter((i) => !drafted.has(i.key)).map((i) => ({ sourceRef: i.key, summary: i.fields?.summary ?? '' }));
    sources.push(...(await postmortemSources(since, drafted)));
    return sources.length ? { sources } : { sources: [], message: 'No new lessons: every incident, reopened bug or postmortem already has a rule.' };
  } catch (err) {
    console.error('listLessonSources failed', err);
    return { error: 'Could not search Jira right now. Try again later.' };
  }
};

export const readLessonSource = async (payload) => {
  const key = payload?.sourceRef?.trim?.() ?? '';
  const page = key.match(PAGE_REF);
  if (page) return readPage(key, page[1]);
  if (!ISSUE_KEY.test(key)) return { error: 'sourceRef must be a Jira issue key like OPS-12 or a page ref like confluence:123.' };
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=summary,description`);
    if (res.status === 404 || res.status === 403) return { error: `Issue ${key} was not found or you cannot see it.` };
    if (!res.ok) return { error: `Could not read ${key} (${res.status}).` };
    const { fields } = await res.json();
    return { sourceRef: key, summary: fields?.summary ?? '', text: adfText(fields?.description).trim().slice(0, MAX_TEXT) };
  } catch (err) {
    console.error('readLessonSource failed', err);
    return { error: `Could not read ${key} right now. Try again later.` };
  }
};

export const createDraftRule = async (payload, context) => {
  const p = payload ?? {};
  const sourceRefs = list(p.sourceRefs);
  const errors = [];
  if (!sourceRefs.length) errors.push({ field: 'sourceRefs', message: 'sourceRefs: cite at least one Jira issue key' });
  const badRef = sourceRefs.find((r) => !ISSUE_KEY.test(r));
  if (badRef) errors.push({ field: 'sourceRefs', message: `sourceRefs: "${badRef}" is not a Jira issue key` });
  const v = validateRule({
    title: p.title,
    why: p.why,
    paths: list(p.paths),
    mustContain: list(p.mustContain),
    mustNotContain: list(p.mustNotContain),
    action: p.action?.trim?.() || 'warn',
  });
  if (!v.ok) errors.push(...v.errors);
  const broad = list(p.mustContain).length ? list(p.paths).find(isBroadGlob) : null;
  if (broad) {
    errors.push({
      field: 'mustContain',
      message: `mustContain: "${broad}" is too broad, since every matched file must contain the pattern. Use mustNotContain on the risky pattern or a narrower glob`,
    });
  }
  if (errors.length) return { errors, message: `Rule not saved. ${errors.map((e) => e.message).join('; ')}.` };
  const r = v.rule;
  const owner = [p.context?.accountId, context?.principal?.accountId].find((a) => typeof a === 'string' && a && a.length <= 128);
  try {
    const rule = await createRule({
      title: r.title,
      why: r.why,
      ownerAccount: owner ?? null,
      status: 'draft',
      check: { files: r.paths, must_contain: r.mustContain, must_not_contain: r.mustNotContain, action: r.action },
      targets: r.paths.map((pathGlob) => ({ pathGlob })),
      sources: sourceRefs.map((sourceRef) => ({ sourceType: 'jira', sourceRef })),
      createdBy: 'agent',
    });
    return { rule: { code: rule.code, title: rule.title, status: rule.status } };
  } catch (err) {
    console.error('createDraftRule failed', err);
    return { error: 'Could not save the draft rule right now. Try again later.' };
  }
};

export const explainRule = async (payload) => {
  const code = payload?.ruleCode?.trim?.() ?? '';
  try {
    const found = RULE_CODE.test(code) ? await getRuleByCode(code) : null;
    const rule = found && (await getRuleById(found.id));
    if (!rule) return { error: `No rule with code ${code || '(empty)'}.` };
    const c = rule.check ?? {};
    const join = (a) => (a?.length ? a.join(', ') : 'none');
    return {
      text: [
        `${rule.code}: ${rule.title} (${rule.status})`,
        `Why: ${rule.why}`,
        `Sources: ${join(rule.sources.map((s) => `${s.sourceType} ${s.sourceRef}`))}`,
        `Owner: ${rule.ownerAccount ?? 'unassigned'}`,
        `Check: files ${join(c.files)}; must contain ${join(c.must_contain)}; must not contain ${join(c.must_not_contain)}; action ${c.action ?? 'warn'}`,
      ].join('\n'),
    };
  } catch (err) {
    console.error('explainRule failed', err);
    return { error: 'Preflight rules are unavailable right now. Try again later.' };
  }
};

const text = (v, max) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);

export const proposeRule = async (payload) => {
  const p = payload ?? {};
  const sourceRef = text(p.sourceRef, 200);
  const errors = sourceRef ? [] : [{ field: 'sourceRef', message: 'sourceRef: must be 1 to 200 characters' }];
  const v = validateRule({ title: p.title, why: p.why, paths: list(p.paths), mustContain: [], mustNotContain: [], action: 'warn' });
  if (!v.ok) errors.push(...v.errors);
  if (errors.length) return { errors, message: `Rule not saved. ${errors.map((e) => e.message).join('; ')}.` };
  const r = v.rule;
  try {
    const rule = await createRule({
      title: r.title,
      why: r.why,
      ownerAccount: null,
      status: 'draft',
      check: { files: r.paths, must_contain: r.mustContain, must_not_contain: r.mustNotContain, action: r.action },
      targets: r.paths.map((pathGlob) => ({ pathGlob })),
      sources: [{ sourceType: 'ai_proposal', sourceRef }],
      createdBy: 'agent',
    });
    return { rule: { code: rule.code, title: rule.title, status: rule.status } };
  } catch (err) {
    console.error('proposeRule failed', err);
    return { error: 'Could not save the proposed rule right now. Try again later.' };
  }
};

export const reportNearMiss = async (payload) => {
  const p = payload ?? {};
  const code = p.ruleCode?.trim?.() ?? '';
  if (!RULE_CODE.test(code)) return { error: 'ruleCode must be a Preflight rule code like PF-12.' };
  const summary = text(p.summary, 2000);
  if (!summary) return { error: 'summary must be 1 to 2000 characters.' };
  const ref = text(p.ref, 200);
  if (!ref) return { error: 'ref must be 1 to 200 characters.' };
  try {
    const rule = await getRuleByCode(code);
    if (!rule) return { error: `No rule with code ${code}.` };
    await addRuleEvent({ ruleId: rule.id, type: 'near_miss', actorType: 'ai', detail: summary, ref });
    return { ok: true, message: `Near miss logged for ${rule.code ?? code}.` };
  } catch (err) {
    console.error('reportNearMiss failed', err);
    return { error: 'Could not log the near miss right now. Try again later.' };
  }
};
