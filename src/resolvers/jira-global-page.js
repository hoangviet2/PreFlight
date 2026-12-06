import ResolverModule from '@forge/resolver';
// "type": "module" makes Forge's bundler hand back the CJS exports object, not the class; vitest hands back the class.
const Resolver = ResolverModule.default ?? ResolverModule;
import { webTrigger } from '@forge/api';
import { kvs } from '@forge/kvs';
import { randomBytes } from 'node:crypto';
import { createRule, getRuleById, listRules, updateRule } from '../db/rules.js';
import { validateRule } from '../checks/validateRule.js';
import { adminOnly, isJiraAdmin, safe, toCheck } from './shared.js';

const resolver = new Resolver();
const STATUSES = ['draft', 'approved', 'rejected', 'stale'];

async function draftOrError(id) {
  if (typeof id !== 'string' || !id) return { error: 'Missing rule id.' };
  const rule = await getRuleById(id);
  if (!rule) return { error: 'Rule not found.' };
  if (rule.status !== 'draft') return { error: 'Only draft rules can be changed.' };
  return { rule };
}

resolver.define(
  'listRules',
  safe(async ({ payload }) => {
    const status = STATUSES.includes(payload?.status) ? payload.status : undefined;
    const rows = await listRules({ status });
    const rules = await Promise.all(rows.map((r) => getRuleById(r.id)));
    // Lets the page offer "Change owner" only to those setOwner accepts.
    return { rules, isAdmin: await isJiraAdmin() };
  }),
);

resolver.define(
  'createRule',
  safe(async ({ payload, context }) => {
    const v = validateRule(payload);
    if (!v.ok) return { errors: v.errors };
    const r = v.rule;
    const rule = await createRule({
      code: `PF-${randomBytes(3).toString('hex').toUpperCase()}`,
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

resolver.define(
  'updateCheck',
  safe(async ({ payload }) => {
    const found = await draftOrError(payload?.id);
    if (found.error) return found;
    const { rule } = found;
    const v = validateRule({ ...payload, title: rule.title, why: rule.why });
    if (!v.ok) return { errors: v.errors };
    // ponytail: targets stay as created; only check_json is editable (spec: edit check only).
    return { rule: await updateRule(rule.id, { check: toCheck(v.rule) }) };
  }),
);

async function approveOne(id, accountId) {
  const found = await draftOrError(id);
  if (found.error) return found;
  const approvedAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
  return { rule: await updateRule(found.rule.id, { status: 'approved', approvedBy: accountId, approvedAt }) };
}

async function rejectOne(id) {
  const found = await draftOrError(id);
  if (found.error) return found;
  return { rule: await updateRule(found.rule.id, { status: 'rejected' }) };
}

resolver.define('approveRule', safe(({ payload, context }) => approveOne(payload?.id, context.accountId)));
resolver.define('rejectRule', safe(({ payload }) => rejectOne(payload?.id)));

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
        res = await one(id, context.accountId);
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

export const handler = resolver.getDefinitions();
