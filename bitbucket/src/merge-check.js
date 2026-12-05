import { postRuleEvents } from './bridge/fetchRules.js';
import { evaluatePr } from './resolvers/bitbucket-pr-card.js';

const LIMIT = 1000;
const TIMEOUT_MS = 4500;
const DEGRADED = "Preflight couldn't check this PR, so it doesn't block the merge";

async function check(workspace, repo, prId) {
  const evaluated = await evaluatePr(workspace, repo, prId);
  if (evaluated.status !== 'ok') return { success: true, message: `${DEGRADED}: ${evaluated.message}` };
  const { rules, pr } = evaluated;
  const approvers = pr.approvers ?? [];
  const blocking = rules.filter(
    ({ rule, outcome }) =>
      outcome === 'FAIL' && rule.check?.action === 'block' && !(rule.ownerAccount && approvers.includes(rule.ownerAccount)),
  );
  if (!blocking.length) return { success: true };

  const ref = `${repo}/pr/${prId}@${pr.sourceCommit}`;
  // Logging must never change the result.
  await Promise.resolve()
    .then(() => postRuleEvents(blocking.map(({ rule }) => ({ ruleCode: rule.code, type: 'hit', ref }))))
    .catch(() => {});

  const lines = blocking.map(({ rule, reasons }) => `${rule.code} ${rule.title}: ${reasons[0]}`);
  const message = `Blocked by Preflight (owner approval lifts it):\n${lines.join('\n')}`;
  return { success: false, message: message.length > LIMIT ? `${message.slice(0, LIMIT - 1)}…` : message };
}

export async function run(event) {
  let timer;
  try {
    // Ids come only from the trusted merge check event.
    const workspace = event?.workspace?.uuid;
    const repo = event?.repository?.uuid;
    const prId = event?.pullrequest?.id;
    if (!workspace || !repo || !prId) return { success: true, message: DEGRADED };
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ success: true, message: `${DEGRADED}: it took too long` }), TIMEOUT_MS);
    });
    return await Promise.race([check(workspace, repo, prId), timeout]);
  } catch {
    return { success: true, message: DEGRADED };
  } finally {
    clearTimeout(timer);
  }
}
