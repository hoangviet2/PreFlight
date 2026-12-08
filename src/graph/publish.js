import { kvs } from '@forge/kvs';
import { graph } from '@forge/teamwork-graph';

const ERROR_KEY = 'graph-publish-error';
const CONNECTION_KEY = 'graph-connection-id';

const list = (v) => [v ?? []].flat().join(', ');
const checkText = (c = {}) =>
  [
    `Files: ${list(c.files)}`,
    c.must_contain?.length && `Must contain: ${list(c.must_contain)}`,
    c.must_not_contain?.length && `Must not contain: ${list(c.must_not_contain)}`,
  ]
    .filter(Boolean)
    .join('\n');

const docId = (rule) => `preflight-rule-${rule.id}`;

// One document per rule; the stable id makes every publish an upsert.
export function ruleToDocument(rule, url) {
  const at = new Date().toISOString();
  return {
    schemaVersion: '1.0',
    id: docId(rule),
    updateSequenceNumber: Date.now(),
    displayName: rule.title,
    url,
    createdAt: at,
    lastUpdatedAt: at,
    ...(rule.ownerAccount && { owners: [{ accountId: rule.ownerAccount }] }),
    // Site-wide, like the global page where every Jira user reads approved rules.
    permissions: [{ accessControls: [{ principals: [{ type: 'ATLASSIAN_WORKSPACE' }] }] }],
    'atlassian:document': {
      type: { category: 'document', mimeType: 'text/plain' },
      content: { mimeType: 'text/plain', text: `${checkText(rule.check)}\n\nWhy: ${rule.why}` },
    },
  };
}

// Never throws: a failure is logged and saved for the admin page banner.
export async function publishRule(rule, url) {
  try {
    const connectionId = await kvs.get(CONNECTION_KEY);
    if (!connectionId) throw new Error('No Teamwork Graph connection yet.');
    const res = await graph.setObjects({ objects: [ruleToDocument(rule, url)], connectionId });
    if (!res.success) throw new Error(res.error ?? 'setObjects failed');
    await kvs.delete(ERROR_KEY);
  } catch (e) {
    console.error('Teamwork Graph publish failed', e);
    try {
      await kvs.set(ERROR_KEY, { message: e.message, at: new Date().toISOString() });
    } catch (e2) {
      console.error(e2);
    }
  }
}

// Never throws: on retire, removes the rule's document so Rovo stops surfacing it. Failures are only logged.
export async function unpublishRule(rule) {
  try {
    const connectionId = await kvs.get(CONNECTION_KEY);
    if (!connectionId) return;
    const res = await graph.deleteObjectsByExternalId({ objectType: 'atlassian:document', externalIds: [docId(rule)], connectionId });
    if (!res.success) throw new Error(res.error ?? 'deleteObjectsByExternalId failed');
  } catch (e) {
    console.error('Teamwork Graph delete failed', e);
  }
}

export const getPublishError = async () => (await kvs.get(ERROR_KEY)) ?? null;
export const hasConnection = async () => !!(await kvs.get(CONNECTION_KEY));

// graph:connector datasource.onConnectionChange: remember the connection publishRule writes to (VERIFY event shape live).
export async function onConnectionChange(event) {
  const e = event?.body ?? event; // docs show both shapes
  if (e?.action === 'DELETED') await kvs.delete(CONNECTION_KEY);
  else if (e?.connectionId) await kvs.set(CONNECTION_KEY, e.connectionId);
}
