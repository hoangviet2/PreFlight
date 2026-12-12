import ResolverModule from '@forge/resolver';
// "type": "module" makes Forge's bundler hand back the CJS exports object, not the class; vitest hands back the class.
const Resolver = ResolverModule.default ?? ResolverModule;
import api, { route, webTrigger } from '@forge/api';
import { kvs } from '@forge/kvs';
import { randomBytes } from 'node:crypto';
import { createRule, getRuleById, listAllRuleEvents, listRules, updateRule } from '../db/rules.js';
import { summarizeNearMisses } from '../checks/nearMiss.js';
import { validateRule } from '../checks/validateRule.js';
import { unpublishRule } from '../graph/publish.js';
import { adminOnly, approveOne, approveRule, isJiraAdmin, rejectOne, rejectRule, safe, toCheck, updateCheck } from './shared.js';

const resolver = new Resolver();
const STATUSES = ['draft', 'approved', 'rejected', 'stale'];

resolver.define(
  'listRules',
  safe(async ({ payload }) => {
    const status = STATUSES.includes(payload?.status) ? payload.status : undefined;
    const rows = await listRules({ status });
    const rules = await Promise.all(rows.map((r) => getRuleById(r.id)));
    // A read failure counts as connected, so it never shows a wrong warning or hides the list.
    let bitbucketConnected = true;
    try {
      bitbucketConnected = (await kvs.get('bitbucket-connected')) === true;
    } catch (e) {
      console.warn('Could not read Bitbucket status', e);
    }
    // Lets the page offer "Change owner" only to those setOwner accepts.
    return { rules, isAdmin: await isJiraAdmin(), bitbucketConnected };
  }),
);

// Separate from listRules so a failure here never hides the rule list.
resolver.define('getNearMisses', safe(async () => summarizeNearMisses(await listAllRuleEvents(), Date.now())));

resolver.define(
  'createRule',
  safe(async ({ payload, context }) => {
    const v = validateRule(payload);
    if (!v.ok) return { errors: v.errors };
    const r = v.rule;
    const rule = await createRule({
      title: r.title,
      why: r.why,
      check: toCheck(r),
      targets: r.paths.map((pathGlob) => ({ pathGlob })),
      sources: [{ sourceType: 'manual', sourceRef: 'Preflight rules page' }],
      createdBy: context.accountId,
      ownerAccount: typeof payload?.ownerAccount === 'string' && payload.ownerAccount ? payload.ownerAccount : context.accountId,
    });
    return { rule };
  }),
);

// Up to 50 drafts, one at a time; a failed rule never stops the rest.
const batch = (one) =>
  safe(async ({ payload, context }) => {
    const ids = payload?.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > 50 || ids.some((id) => typeof id !== 'string' || !id))
      return { error: 'Pick between 1 and 50 draft rules.' };
    const succeeded = [];
    const failed = [];
    for (const id of new Set(ids)) {
      let res;
      try {
        res = await one(id, context);
      } catch (e) {
        console.error(e);
        res = { error: 'Something went wrong. Try again.' };
      }
      if (res.error) failed.push({ id, error: res.error });
      else succeeded.push(id);
    }
    return { succeeded, failed };
  });

resolver.define('approveRules', batch(approveOne));
resolver.define('rejectRules', batch(rejectOne));
resolver.define('updateCheck', updateCheck);
resolver.define('approveRule', approveRule);
resolver.define('rejectRule', rejectRule);

// Any status: the merge check reads the owner of approved rules. Only the current owner or a Jira admin.
resolver.define(
  'setOwner',
  safe(async ({ payload, context }) => {
    const { id, ownerAccount } = payload ?? {};
    if (typeof id !== 'string' || !id) return { error: 'Missing rule id.' };
    if (typeof ownerAccount !== 'string' || !ownerAccount) return { error: 'Pick an owner.' };
    const rule = await getRuleById(id);
    if (!rule) return { error: 'Rule not found.' };
    if (rule.ownerAccount !== context.accountId && !(await isJiraAdmin()))
      return { error: 'Only the rule owner or a Jira admin can change the owner.', forbidden: true };
    return { rule: await updateRule(id, { ownerAccount }) };
  }),
);

// Approved -> stale, and the Teamwork Graph document goes. Same gate as setOwner.
resolver.define(
  'retireRule',
  safe(async ({ payload, context }) => {
    const id = payload?.id;
    if (typeof id !== 'string' || !id) return { error: 'Missing rule id.' };
    const rule = await getRuleById(id);
    if (!rule) return { error: 'Rule not found.' };
    if (rule.ownerAccount !== context.accountId && !(await isJiraAdmin()))
      return { error: 'Only the rule owner or a Jira admin can retire a rule.', forbidden: true };
    if (rule.status !== 'approved') return { error: 'Only approved rules can be retired.' };
    const updated = await updateRule(id, { status: 'stale' });
    await unpublishRule(rule);
    return { rule: updated };
  }),
);

async function bridgeSettings(regenerate) {
  let secret = regenerate ? null : await kvs.getSecret('bridge-secret');
  if (!secret) {
    secret = randomBytes(32).toString('hex');
    await kvs.setSecret('bridge-secret', secret);
  }
  return { url: await webTrigger.getUrl('rules-bridge'), secret };
}

const BRIDGE_ADMINS = 'Only Jira admins can manage the Bitbucket connection.';
resolver.define('getBridgeSettings', adminOnly(() => bridgeSettings(false), BRIDGE_ADMINS));
resolver.define('regenerateBridgeSecret', adminOnly(() => bridgeSettings(true), BRIDGE_ADMINS));

const JIRA_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
const PR_FRAGMENT = 'edges { node { __typename ... on ExternalPullRequest { id title url } } }';

// Pure: one curated-query connection -> card links. https only, deduped by url, at most 5.
export function toRelatedWork(connection) {
  const seen = new Set();
  const out = [];
  for (const e of Array.isArray(connection?.edges) ? connection.edges : []) {
    const n = e?.node;
    if (typeof n?.url !== 'string' || !n.url.startsWith('https://') || seen.has(n.url)) continue;
    seen.add(n.url);
    out.push({ key: 'PR', summary: typeof n.title === 'string' && n.title ? n.title : n.url, url: n.url });
    if (out.length === 5) break;
  }
  return out;
}

const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error('Teamwork Graph timed out')), ms));

// Curated query jiraWorkItemLinkedExternalPullRequests: PRs linked to each rule's Jira source issues.
async function relatedWork(ruleIds, cloudId) {
  const rules = (await Promise.all(ruleIds.map((id) => getRuleById(id)))).filter(Boolean);
  const keysByRule = rules.map((r) => [
    r.id,
    [...new Set((r.sources ?? []).filter((s) => s?.sourceType === 'jira' && JIRA_KEY.test(s.sourceRef)).map((s) => s.sourceRef))],
  ]);
  // ponytail: 25 issues per page load keeps one graph call small; raise with pagination if rules cite more.
  const keys = [...new Set(keysByRule.flatMap(([, k]) => k))].slice(0, 25);
  if (!keys.length) return {};
  // The curated query takes the work item ARI, which needs the numeric issue id.
  const ids = await Promise.all(
    keys.map(async (key) => {
      const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=summary`);
      return res.ok ? (await res.json()).id : null;
    }),
  );
  const found = keys.map((key, i) => ({ key, id: ids[i] })).filter((k) => k.id);
  if (!found.length) return {};
  const query = `query RelatedWork(${found.map((_, i) => `$id${i}: ID!`).join(', ')}) { ${found
    .map((_, i) => `w${i}: jiraWorkItemLinkedExternalPullRequests(id: $id${i}, first: 5) { ${PR_FRAGMENT} }`)
    .join(' ')} }`;
  const variables = Object.fromEntries(found.map((k, i) => [`id${i}`, `ari:cloud:jira:${cloudId}:issue/${k.id}`]));
  const res = await api.asUser().requestTeamworkGraph(query, variables);
  const body = await res.json();
  if (!res.ok || body?.errors?.length) throw new Error(`Teamwork Graph: ${res.status} ${JSON.stringify(body?.errors ?? '')}`);
  const byKey = Object.fromEntries(found.map((k, i) => [k.key, body?.data?.[`w${i}`]]));
  const related = {};
  for (const [ruleId, ruleKeys] of keysByRule) {
    const items = toRelatedWork({ edges: ruleKeys.flatMap((k) => byKey[k]?.edges ?? []) });
    if (items.length) related[ruleId] = items;
  }
  return related;
}

// Never throws: any failure, forbidden scope or timeout means no related work on the cards.
resolver.define('getRelatedWork', async ({ payload, context }) => {
  try {
    const ruleIds = (Array.isArray(payload?.ruleIds) ? payload.ruleIds : []).filter((id) => typeof id === 'string').slice(0, 50);
    if (!ruleIds.length) return { related: {} };
    return { related: await Promise.race([relatedWork(ruleIds, context?.cloudId), timeout(5000)]) };
  } catch (e) {
    console.warn('getRelatedWork failed', e);
    return { related: {} };
  }
});

export const handler = resolver.getDefinitions();
