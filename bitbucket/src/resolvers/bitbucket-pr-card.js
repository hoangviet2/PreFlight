import ResolverModule from '@forge/resolver';
// "type": "module" makes Forge's bundler hand back the CJS exports object, not the class; vitest hands back the class.
const Resolver = ResolverModule.default ?? ResolverModule;
import { getBridgedRules, postRuleEvents } from '../bridge/fetchRules.js';
import { getDiff, getDiffstat, getFileAtCommit, getPullRequest } from '../bitbucket/client.js';
import { parseDiff } from '../bitbucket/parseDiff.js';
import { evaluateRules } from '../../../src/checks/engine.js';

const RANK = { PASS: 0, WARN: 1, FAIL: 2, ERROR: 3 };
const TOO_LARGE = 'This PR is too large for Preflight to check (over 50 files or very large files)';
const ERROR = 'Preflight could not check this PR right now. Try again in a moment.';
// Bitbucket REST takes UUIDs in braces; Forge may hand them over bare.
const wrapUuid = (id) => (id && !String(id).startsWith('{') ? `{${id}}` : id);

// Shared by the PR card and the merge check: one worst outcome per matching rule.
export async function evaluatePr(workspace, repo, prId) {
  const bridge = await getBridgedRules();
  if (!bridge.ok && !bridge.rules.length) return { status: 'error', message: bridge.message };
  const warning = bridge.ok ? undefined : bridge.message;

  const [pr, stat, diff] = await Promise.all([
    getPullRequest(workspace, repo, prId),
    getDiffstat(workspace, repo, prId),
    getDiff(workspace, repo, prId),
  ]);
  if (!pr.ok || !stat.ok || !diff.ok) {
    console.error('Bitbucket read failed', { pr: pr.message, stat: stat.message, diff: diff.message });
    return { status: 'error', message: ERROR };
  }
  if (stat.partial) return { status: 'too_large', message: TOO_LARGE };

  const added = new Map(parseDiff(diff.text).map((f) => [f.path, f.addedLines]));
  const changedFiles = stat.files
    .filter((f) => f.status !== 'removed')
    .map((f) => ({ path: f.path, addedLines: added.get(f.path) ?? [] }));  let skipped = false;
  const fetchFile = async (path) => {
    const r = await getFileAtCommit(workspace, repo, pr.sourceCommit, path);
    if (!r.ok) throw new Error(r.message);
    if (r.skipped) skipped = true;
    return r.text ?? '';
  };
  const { partial, results } = await evaluateRules(bridge.rules, changedFiles, fetchFile);
  if (partial || skipped) return { status: 'too_large', message: TOO_LARGE };

  const rules = bridge.rules
    .map((rule) => {
      const own = results.filter((r) => r.code === rule.code);
      if (!own.length) return null;
      const outcome = own.reduce((w, r) => (RANK[r.status] > RANK[w] ? r.status : w), 'PASS');
      return { rule, outcome, reasons: [...new Set(own.filter((r) => r.status === outcome).map((r) => r.reason))] };
    })
    .filter(Boolean)
    .sort((a, b) => RANK[b.outcome] - RANK[a.outcome]);
  return { status: 'ok', rules, pr, warning };
}

// The one count line, shared by the PR card and the PR comment.
export function countLine(rules) {
  const count = (o) => rules.filter((r) => r.outcome === o).length;
  const warnings = count('WARN');
  const errors = count('ERROR');
  return (
    `${count('FAIL')} failed, ${warnings} warning${warnings === 1 ? '' : 's'}, ${count('PASS')} passed` +
    (errors ? `, ${errors} could not be checked` : '')
  );
}

export async function getPrChecks(context) {
  // Ids come only from the Forge context, never the payload.
  // The PR card's extension context has repository and pullRequest but no workspace; that is context.workspaceId.
  const ext = context?.extension ?? {};
  const workspace = ext.workspace?.uuid ?? wrapUuid(context?.workspaceId);
  const repo = ext.repository?.uuid;
  const prId = ext.pullRequest?.id;
  if (!workspace || !repo || !prId) {
    console.error('PR card context missing ids', { workspace: !!workspace, repo: !!repo, prId: !!prId });
    return { status: 'error', message: ERROR };
  }

  const evaluated = await evaluatePr(workspace, repo, prId);
  if (evaluated.status !== 'ok') return evaluated;
  const { rules, pr, warning } = evaluated;
  if (!rules.length) return { status: 'empty', message: warning };

  const ref = `${repo}/pr/${prId}@${pr.sourceCommit}`;
  const events = rules.flatMap(({ rule, outcome }) => [
    { ruleCode: rule.code, type: 'shown', ref },
    ...(outcome === 'PASS' ? [] : [{ ruleCode: rule.code, type: 'hit', ref }]),
  ]);
  // Logging must never change the card.
  await postRuleEvents(events).catch(() => {});

  return { status: 'ok', summary: countLine(rules), rules, message: warning };
}

const resolver = new Resolver();
resolver.define('getPrChecks', async ({ context }) => {
  try {
    return await getPrChecks(context);
  } catch (e) {
    console.error(e);
    return { status: 'error', message: ERROR };
  }
});

export const handler = resolver.getDefinitions();
