import { beforeEach, describe, expect, test, vi } from 'vitest';

const store = new Map();
vi.mock('@forge/kvs', () => ({
  kvs: {
    get: vi.fn(async (k) => store.get(k)),
    set: vi.fn(async (k, v) => store.set(k, v)),
    delete: vi.fn(async (k) => store.delete(k)),
  },
}));
const setObjects = vi.fn();
const deleteObjects = vi.fn();
vi.mock('@forge/teamwork-graph', () => ({
  graph: { setObjects: (...a) => setObjects(...a), deleteObjectsByExternalId: (...a) => deleteObjects(...a) },
}));

const { ruleToDocument, publishRule, unpublishRule, getPublishError, hasConnection, onConnectionChange } = await import('../src/graph/publish.js');
const rule = { id: 'r1', title: 'Use idempotency keys', why: 'Double charges in INC-1', ownerAccount: 'acc-1', check: { files: ['src/pay/**'], must_contain: ['idempotencyKey'] } };

beforeEach(() => {
  store.clear();
  store.set('graph-connection-id', 'conn-1');
  setObjects.mockReset();
  deleteObjects.mockReset();
});

describe('Teamwork Graph publish', () => {
  test('ruleToDocument maps a rule to a stable, site-wide document', () => {
    const a = ruleToDocument(rule, 'https://x/jira/apps/a/e');
    expect(a.id).toBe('preflight-rule-r1');
    expect(ruleToDocument(rule).id).toBe(a.id);
    expect(a).toMatchObject({ displayName: rule.title, url: 'https://x/jira/apps/a/e', owners: [{ accountId: 'acc-1' }] });
    expect(a.permissions[0].accessControls[0].principals).toEqual([{ type: 'ATLASSIAN_WORKSPACE' }]);
    const text = a['atlassian:document'].content.text;
    expect(text).toContain('src/pay/**');
    expect(text).toContain('idempotencyKey');
    expect(text).toContain(rule.why);
  });

  test('a client error is caught and saved', async () => {
    setObjects.mockRejectedValue(new Error('boom'));
    await expect(publishRule(rule)).resolves.toBeUndefined();
    expect(await getPublishError()).toMatchObject({ message: 'boom', at: expect.any(String) });
  });

  test('success deletes the saved error', async () => {
    store.set('graph-publish-error', { message: 'old' });
    setObjects.mockResolvedValue({ success: true });
    await publishRule(rule);
    expect(setObjects).toHaveBeenCalledWith({ objects: [expect.objectContaining({ id: 'preflight-rule-r1' })], connectionId: 'conn-1' });
    expect(await getPublishError()).toBeNull();
  });

  test('unpublishRule deletes the rule document when a connection exists', async () => {
    deleteObjects.mockResolvedValue({ success: true });
    await unpublishRule(rule);
    expect(deleteObjects).toHaveBeenCalledWith({ objectType: 'atlassian:document', externalIds: ['preflight-rule-r1'], connectionId: 'conn-1' });
  });

  test('unpublishRule does nothing without a connection', async () => {
    store.delete('graph-connection-id');
    expect(await hasConnection()).toBe(false);
    await unpublishRule(rule);
    expect(deleteObjects).not.toHaveBeenCalled();
  });

  test('unpublishRule never throws and leaves the publish error alone', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    deleteObjects.mockRejectedValue(new Error('boom'));
    await expect(unpublishRule(rule)).resolves.toBeUndefined();
    deleteObjects.mockResolvedValue({ success: false, error: 'nope' });
    await expect(unpublishRule(rule)).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(await getPublishError()).toBeNull();
    spy.mockRestore();
  });

  test('onConnectionChange stores and clears the connection id, top-level or under body', async () => {
    await onConnectionChange({ body: { action: 'CREATED', connectionId: 'c-body' } });
    expect(store.get('graph-connection-id')).toBe('c-body');
    await onConnectionChange({ action: 'UPDATED', connectionId: 'c-top' });
    expect(store.get('graph-connection-id')).toBe('c-top');
    await onConnectionChange({ body: { action: 'DELETED', connectionId: 'c-top' } });
    expect(store.has('graph-connection-id')).toBe(false);
  });
});
