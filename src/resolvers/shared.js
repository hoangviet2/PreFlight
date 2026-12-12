import api, { route } from '@forge/api';
import { getRuleById, updateRule } from '../db/rules.js';
import { validateRule } from '../checks/validateRule.js';
import { publishRule } from '../graph/publish.js';

// Global page URL, from the module's localId: ari:cloud:ecosystem::extension/<appId>/<envId>/static/<key>.
export function rulesPageUrl(context) {
  const m = /extension\/([^/]+)\/([^/]+)\//.exec(context?.localId ?? '');
  return m ? `/jira/apps/${m[1]}/${m[2]}` : undefined;
}

export const toCheck = (r) => ({ files: r.paths, must_contain: r.mustContain, must_not_contain: r.mustNotContain, action: r.action });

// Every resolver returns { error } instead of throwing, so the page never crashes.
export const safe = (fn) => async (req) => {
  try {
    return await fn(req);
  } catch (e) {
    console.error(e);
    return { error: 'Something went wrong. Try again.' };
  }
};

// Jira admins only, checked as the user before anything else.
export async function isJiraAdmin() {
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  if (!res.ok) return false;
  return (await res.json()).permissions?.ADMINISTER?.havePermission === true;
}

export const adminOnly = (fn, error) =>
  safe(async (req) => ((await isJiraAdmin()) ? fn(req) : { error, forbidden: true }));

async function draftOrError(id) {
  if (typeof id !== 'string' || !id) return { error: 'Missing rule id.' };
  const rule = await getRuleById(id);
  if (!rule) return { error: 'Rule not found.' };
  if (rule.status !== 'draft') return { error: 'Only draft rules can be changed.' };
  return { rule };
}

// Draft review, shared by the global page and the issue panel.
export const updateCheck = safe(async ({ payload }) => {
  const found = await draftOrError(payload?.id);
  if (found.error) return found;
  const { rule } = found;
  const v = validateRule({ ...payload, title: rule.title, why: rule.why });
  if (!v.ok) return { errors: v.errors };
  // ponytail: targets stay as created; only check_json is editable (spec: edit check only).
  return { rule: await updateRule(rule.id, { check: toCheck(v.rule) }) };
});

export async function approveOne(id, context) {
  const found = await draftOrError(id);
  if (found.error) return found;
  const approvedAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const fields = { status: 'approved', approvedBy: context.accountId, approvedAt };
  // An approved rule always has an owner, or its block can never be lifted.
  if (!found.rule.ownerAccount) fields.ownerAccount = context.accountId;
  const rule = await updateRule(found.rule.id, fields);
  const path = rulesPageUrl(context);
  await publishRule(rule, path && `${context.siteUrl ?? ''}${path}`).catch(console.error);
  return { rule };
}

export async function rejectOne(id) {
  const found = await draftOrError(id);
  if (found.error) return found;
  return { rule: await updateRule(found.rule.id, { status: 'rejected' }) };
}

export const approveRule = safe(({ payload, context }) => approveOne(payload?.id, context));
export const rejectRule = safe(({ payload }) => rejectOne(payload?.id));
