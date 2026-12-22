import { kvs } from '@forge/kvs';
import { postPrComment, updatePrComment } from './bitbucket/client.js';
import { evaluatePr } from './resolvers/bitbucket-pr-card.js';

const CREATED = 'avi:bitbucket:created:pullrequest';
// Backticks would close the code span; whitespace runs would break the list line.
const code = (s) => `\`${String(s).replace(/`/g, '').replace(/\s+/g, ' ')}\``;

export function buildComment(evaluated) {
  if (evaluated.status !== 'ok') return `Preflight could not check this PR: ${evaluated.message}`;
  const { rules, warning } = evaluated;
  const lines = [];
  if (!rules.length) {
    lines.push('**Preflight**: No Preflight rules apply to these files');
  } else {
    const count = (o) => rules.filter((r) => r.outcome === o).length;
    const errors = count('ERROR');
    lines.push(
      `**Preflight**: ${count('FAIL')} failed, ${count('WARN')} warnings, ${count('PASS')} passed` +
        (errors ? `, ${errors} could not be checked` : ''),
    );
  }
  if (warning) lines.push('', `_${warning}_`);
  for (const { rule, outcome, reasons } of rules) {
    lines.push('', `- **${rule.code} ${rule.title}**: ${outcome} (${rule.check?.action})`);
    for (const reason of reasons) lines.push(`  - ${code(reason)}`);
    if (rule.why) lines.push(`  - Why: ${rule.why}`);
  }
  return lines.join('\n');
}

export async function run(event) {
  try {
    // Ids come only from the trusted Bitbucket event.
    const workspace = event?.workspace?.uuid;
    const repo = event?.repository?.uuid;
    const prId = event?.pullrequest?.id;
    if (!workspace || !repo || !prId) {
      console.error('PR comment event missing ids', { workspace: !!workspace, repo: !!repo, prId: !!prId });
      return;
    }
    // changes.sourceBranch is set only when the PR got a new commit, so other updates (including our edits) don't loop.
    if (event.eventType !== CREATED && !event.changes?.sourceBranch) return;

    const raw = buildComment(await evaluatePr(workspace, repo, prId));
    // KVS keys allow letters, digits and : . _ - # but not braces.
    const key = `pr-comment:${String(repo).replace(/[{}]/g, '')}:${prId}`;
    const stored = await kvs.get(key);
    if (stored) {
      const r = await updatePrComment(workspace, repo, prId, stored, raw);
      if (r.ok) return;
      if (r.status !== 404) return console.error('PR comment update failed', r.message);
    }
    const r = await postPrComment(workspace, repo, prId, raw);
    if (!r.ok) return console.error('PR comment post failed', r.message);
    await kvs.set(key, r.id);
  } catch (e) {
    console.error('PR comment failed', e);
  }
}
