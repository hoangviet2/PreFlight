import ResolverModule from '@forge/resolver';
// "type": "module" makes Forge's bundler hand back the CJS exports object, not the class; vitest hands back the class.
const Resolver = ResolverModule.default ?? ResolverModule;
import api, { route } from '@forge/api';
import { createRule, deleteDemoRules, getRuleByCode, listRules } from '../db/rules.js';
import { validateRule } from '../checks/validateRule.js';
import { DEMO_ISSUES, DEMO_LABEL, DEMO_RULES } from '../seed/demoData.js';
import { adminOnly, toCheck } from './shared.js';

const resolver = new Resolver();
const ADMINS = 'Jira admins only.';
const jira = (path, init) => api.asUser().requestJira(path, init);
const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const issueUrl = (key) => `/browse/${key}`;

// Global page URL, from the module's localId: ari:cloud:ecosystem::extension/<appId>/<envId>/static/<key>.
function rulesPageUrl(context) {
  const m = /extension\/([^/]+)\/([^/]+)\//.exec(context?.localId ?? '');
  return m ? `/jira/apps/${m[1]}/${m[2]}` : undefined;
}

async function ok(res) {
  if (res.ok) return res.status === 204 ? null : res.json();
  throw new Error(`Jira returned ${res.status}`);
}

async function projects() {
  // ponytail: first 50 projects only; add paging if admins report a missing project.
  const data = await ok(await jira(route`/rest/api/3/project/search?expand=issueTypes&maxResults=50`));
  return data.values ?? [];
}

async function searchKeys(jql) {
  const data = await ok(await jira(route`/rest/api/3/search/jql?jql=${jql}&fields=summary&maxResults=100`));
  return (data.issues ?? []).map((i) => i.key);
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
    const out = { created: [], skipped: [], failed: [] };

    for (const issue of DEMO_ISSUES) {
      try {
        const summary = issue.summary.replace(/"/g, '\\"');
        const jql = `project = "${project.key}" AND labels = ${DEMO_LABEL} AND summary ~ "${summary}"`;
        const [existing] = await searchKeys(jql);
        if (existing) {
          out.skipped.push({ kind: 'issue', key: existing, url: issueUrl(existing) });
          continue;
        }
        const type = types.find((t) => t.name === issue.type) ?? types[0];
        if (!type) throw new Error('Project has no issue types.');
        const fields = { project: { key: project.key }, issuetype: { id: type.id }, summary: issue.summary, labels: issue.labels };
        if (issue.description) fields.description = adf(issue.description);
        const { key } = await ok(await jira(route`/rest/api/3/issue`, json({ fields })));
        out.created.push({ kind: 'issue', key, url: issueUrl(key) });
      } catch (e) {
        out.failed.push({ item: issue.summary, error: e.message });
      }
    }

    const url = rulesPageUrl(context);
    for (const { code, sources, ...draft } of DEMO_RULES) {
      try {
        if (await getRuleByCode(code)) {
          out.skipped.push({ kind: 'rule', code, url });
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
        });
        out.created.push({ kind: 'rule', code, url });
      } catch (e) {
        out.failed.push({ item: code, error: e.message });
      }
    }
    return out;
  }, ADMINS),
);

resolver.define(
  'removeDemoData',
  adminOnly(async ({ context }) => {
    const out = { created: [], failed: [] };
    for (const key of await searchKeys(`labels = ${DEMO_LABEL}`)) {
      try {
        await ok(await jira(route`/rest/api/3/issue/${key}`, { method: 'DELETE' }));
        out.created.push({ kind: 'issue', key });
      } catch (e) {
        out.failed.push({ item: key, error: e.message });
      }
    }
    try {
      const demo = (await listRules()).filter((r) => r.isDemo);
      await deleteDemoRules();
      const url = rulesPageUrl(context);
      out.created.push(...demo.map((r) => ({ kind: 'rule', code: r.code, url })));
    } catch (e) {
      out.failed.push({ item: 'demo rules', error: e.message });
    }
    return out;
  }, ADMINS),
);

export const handler = resolver.getDefinitions();
