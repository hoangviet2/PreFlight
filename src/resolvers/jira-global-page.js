import ResolverModule from '@forge/resolver';
// "type": "module" makes Forge's bundler hand back the CJS exports object, not the class; vitest hands back the class.
const Resolver = ResolverModule.default ?? ResolverModule;
import { webTrigger } from '@forge/api';
import { kvs } from '@forge/kvs';
import { randomBytes } from 'node:crypto';
import { createRule, getRuleById, listRules, updateRule } from '../db/rules.js';
import { validateRule } from '../checks/validateRule.js';
import { adminOnly, approveRule, isJiraAdmin, rejectRule, safe, toCheck, updateCheck } from './shared.js';

const resolver = new Resolver();
const STATUSES = ['draft', 'approved', 'rejected', 'stale'];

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
