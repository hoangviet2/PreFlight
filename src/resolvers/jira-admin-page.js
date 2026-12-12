import ResolverModule from '@forge/resolver';
// "type": "module" makes Forge's bundler hand back the CJS exports object, not the class; vitest hands back the class.
const Resolver = ResolverModule.default ?? ResolverModule;
import api, { route } from '@forge/api';
import { createRule, deleteDemoRules, getRuleByCode, listRules } from '../db/rules.js';
import { validateRule } from '../checks/validateRule.js';
import { DEMO_ISSUES, DEMO_LABEL, DEMO_POSTMORTEMS, DEMO_RULES } from '../seed/demoData.js';
import { getPublishError, hasConnection } from '../graph/publish.js';
import { adminOnly, rulesPageUrl, toCheck } from './shared.js';

const resolver = new Resolver();
const ADMINS = 'Jira admins only.';
const jira = (path, init) => api.asUser().requestJira(path, init);
const conf = (path, init) => api.asUser().requestConfluence(path, init);
const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const issueUrl = (key) => `/browse/${key}`;

async function ok(res, product = 'Jira') {
  if (res.ok) return res.status === 204 ? null : res.json();
  throw new Error(`${product} returned ${res.status}`);
}
const okC = (res) => ok(res, 'Confluence');

async function projects() {
  // ponytail: first 50 projects only; add paging if admins report a missing project.
  const data = await ok(await jira(route`/rest/api/3/project/search?expand=issueTypes&maxResults=50`));
  return data.values ?? [];
}

async function searchKeys(jql) {
  const data = await ok(await jira(route`/rest/api/3/search/jql?jql=${jql}&fields=summary&maxResults=100`));
  return (data.issues ?? []).map((i) => i.key);
}

// ponytail: first 100 demo pages; enough for 3 seeded postmortems.
async function demoPages() {
  const cql = `type = page AND label = "${DEMO_LABEL}"`;
  const data = await okC(await conf(route`/wiki/rest/api/content/search?cql=${cql}&limit=100`));
  return data.results ?? [];
}

async function pickSpace() {
  const eng = await okC(await conf(route`/wiki/api/v2/spaces?keys=ENG`));
  if (eng.results?.[0]) return eng.results[0];
  // ponytail: first current global space; a create failure there is reported as "Confluence unavailable".
  const any = await okC(await conf(route`/wiki/api/v2/spaces?type=global&status=current&limit=1`));
  if (any.results?.[0]) return any.results[0];
  throw new Error('no Confluence space you can create pages in');
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pageBody = (lines, key) =>
  [`<p>Linked issue: <a href="${issueUrl(key)}">${key}</a></p>`, ...lines.map((l) => `<p>${esc(l)}</p>`)].join('');

// 'skip' when the page already links to `key`, else 'update' (other project, no link, empty body).
export const pageAction = (storage, key) => (storage?.match(/href="\/browse\/([^"]+)"/)?.[1] === key ? 'skip' : 'update');

// Creates the postmortems, re-pointing existing ones to `keys`; returns null when every page exists, else a one-line reason.
async function seedPostmortems(keys, out) {
  let space, existing;
  try {
    space = await pickSpace();
    existing = await demoPages();
  } catch (e) {
    return e.message;
  }
  let reason = null;
  for (const pm of DEMO_POSTMORTEMS) {
    try {
      const key = keys[pm.issue];
      if (!key) throw new Error('linked demo issue is missing');
      const found = existing.find((p) => p.title === pm.title);
      if (found) {
        const page = await okC(await conf(route`/wiki/api/v2/pages/${found.id}?body-format=storage`));
        if (pageAction(page.body?.storage?.value, key) === 'skip') {
          out.skipped.push({ kind: 'page', key: pm.title });
          continue;
        }
        const body = { id: found.id, status: 'current', title: pm.title, body: { representation: 'storage', value: pageBody(pm.body, key) }, version: { number: page.version.number + 1 } };
        await okC(await conf(route`/wiki/api/v2/pages/${found.id}`, { ...json(body), method: 'PUT' }));
        out.updated.push({ kind: 'page', key: pm.title });
        continue;
      }
      const body = { spaceId: space.id, status: 'current', title: pm.title, body: { representation: 'storage', value: pageBody(pm.body, key) } };
      const page = await okC(await conf(route`/wiki/api/v2/pages`, json(body)));
      await okC(await conf(route`/wiki/rest/api/content/${page.id}/label`, json([{ prefix: 'global', name: 'postmortem' }, { prefix: 'global', name: DEMO_LABEL }])));
      out.created.push({ kind: 'page', key: pm.title });
    } catch (e) {
      out.failed.push({ item: pm.title, error: e.message });
      reason = reason ?? `${pm.title}: ${e.message}`;
    }
  }
  return reason;
}

const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

resolver.define(
  'listProjects',
  adminOnly(async () => ({ projects: (await projects()).map((p) => ({ key: p.key, name: p.name })) }), ADMINS),
);

resolver.define(
  'loadDemoData',
  adminOnly(async ({ payload, context }) => {
    const project = (await projects()).find((p) => p.key === payload?.projectKey);
    if (!project) return { error: 'Pick a project you can see.' };
    const types = (project.issueTypes ?? []).filter((t) => !t.subtask);
    const out = { created: [], updated: [], skipped: [], failed: [] };

    const keys = [];
    for (const [i, issue] of DEMO_ISSUES.entries()) {
      try {
        const summary = issue.summary.replace(/"/g, '\\"');
        const jql = `project = "${project.key}" AND labels = ${DEMO_LABEL} AND summary ~ "${summary}"`;
        const [existing] = await searchKeys(jql);
        if (existing) {
          keys[i] = existing;
          out.skipped.push({ kind: 'issue', key: existing, url: issueUrl(existing) });
          continue;
        }
        const type = types.find((t) => t.name === issue.type) ?? types[0];
        if (!type) throw new Error('Project has no issue types.');
        const fields = { project: { key: project.key }, issuetype: { id: type.id }, summary: issue.summary, labels: issue.labels };
        if (issue.description) fields.description = adf(issue.description);
        const { key } = await ok(await jira(route`/rest/api/3/issue`, json({ fields })));
        keys[i] = key;
        out.created.push({ kind: 'issue', key, url: issueUrl(key) });
      } catch (e) {
        out.failed.push({ item: issue.summary, error: e.message });
      }
    }

    const confluence = await seedPostmortems(keys, out);
    if (!confluence) return out;
    out.confluence = confluence;
    const url = rulesPageUrl(context);
    for (const { code, sources, ...draft } of DEMO_RULES) {
      try {
        if (await getRuleByCode(code)) {
          out.skipped.push({ kind: 'rule', code, url, note: 'pre-made' });
          continue;
        }
        const v = validateRule(draft);
        if (!v.ok) throw new Error(v.errors.map((e) => e.message).join('; '));
        await createRule({
          code,
          title: v.rule.title,
          why: v.rule.why,
          status: 'draft',
          isDemo: true,
          check: toCheck(v.rule),
          targets: v.rule.paths.map((pathGlob) => ({ pathGlob })),
          sources: sources.map((ref) => ({ sourceType: /^[A-Z]+-\d+$/.test(ref) ? 'jira' : 'manual', sourceRef: ref })),
          createdBy: context.accountId,
          ownerAccount: context.accountId,
        });
        out.created.push({ kind: 'rule', code, url, note: 'pre-made' });
      } catch (e) {
        out.failed.push({ item: code, error: e.message });
      }
    }
    return out;
  }, ADMINS),
);

resolver.define(
  'removeDemoData',
  adminOnly(async () => {
    const out = { created: [], failed: [] };
    try {
      const titles = new Set(DEMO_POSTMORTEMS.map((pm) => pm.title));
      for (const page of await demoPages()) {
        if (!titles.has(page.title)) continue;
        try {
          await okC(await conf(route`/wiki/api/v2/pages/${page.id}`, { method: 'DELETE' }));
          out.created.push({ kind: 'page', key: page.title });
        } catch (e) {
          out.failed.push({ item: page.title, error: e.message });
        }
      }
    } catch (e) {
      out.failed.push({ item: 'Confluence pages', error: e.message });
    }
    for (const key of await searchKeys(`labels = ${DEMO_LABEL}`)) {
      try {
        const res = await jira(route`/rest/api/3/issue/${key}`, { method: 'DELETE' });
        if (res.status === 403) {
          out.failed.push({ item: key, error: `You need the Delete issues permission in ${key.replace(/-\d+$/, '')}` });
          continue;
        }
        await ok(res);
        out.created.push({ kind: 'issue', key });
      } catch (e) {
        out.failed.push({ item: key, error: e.message });
      }
    }
    try {
      const demo = (await listRules()).filter((r) => r.isDemo);
      await deleteDemoRules();
      out.created.push(...demo.map((r) => ({ kind: 'rule', code: r.code })));
    } catch (e) {
      out.failed.push({ item: 'demo rules', error: e.message });
    }
    return out;
  }, ADMINS),
);

resolver.define(
  'getGraphStatus',
  adminOnly(async () => ({ failure: await getPublishError(), noConnection: !(await hasConnection()) }), ADMINS),
);

export const handler = resolver.getDefinitions();
