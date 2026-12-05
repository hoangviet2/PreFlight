import ResolverModule from '@forge/resolver';
// "type": "module" makes Forge's bundler hand back the CJS exports object, not the class; vitest hands back the class.
const Resolver = ResolverModule.default ?? ResolverModule;
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';

// Only the Jira web trigger host the egress allowlist permits: https, no credentials, no custom port.
export function validateBridgeUrl(value) {
  let u;
  try {
    u = new URL(value);
  } catch {
    return false;
  }
  return u.protocol === 'https:' && u.hostname.endsWith('.hello.atlassian-dev.net') && !u.username && !u.password && !u.port;
}

// Never returns the secret, only whether one is saved.
async function getSettings() {
  const [url, secret] = await Promise.all([kvs.get('bridge-url'), kvs.getSecret('bridge-secret')]);
  return { url: url ?? null, secretSet: Boolean(secret) };
}

// Workspace admins (owner permission) only, checked as the user. Fails closed.
async function isWorkspaceAdmin(workspace) {
  if (!workspace) return false;
  const res = await api.asUser().requestBitbucket(route`/2.0/user/workspaces/${workspace}/permission`);
  if (!res.ok) return false;
  return (await res.json()).permission === 'owner';
}

async function saveSettings({ url, secret } = {}, context) {
  if (!(await isWorkspaceAdmin(context?.extension?.workspace?.uuid))) {
    return { error: 'Only workspace admins can change Preflight settings.' };
  }
  if (typeof url !== 'string' || !validateBridgeUrl(url.trim())) {
    return { error: 'Paste the web trigger URL from the Preflight page in Jira (https://….hello.atlassian-dev.net/…).' };
  }
  if (typeof secret !== 'string' || !secret.trim() || secret.trim().length > 256) {
    return { error: 'Paste the secret from the Preflight page in Jira (1 to 256 characters).' };
  }
  await kvs.set('bridge-url', url.trim());
  await kvs.setSecret('bridge-secret', secret.trim());
  return getSettings();
}

const safe = (fn) => async (req) => {
  try {
    return await fn(req);
  } catch (e) {
    console.error(e);
    return { error: 'Something went wrong. Try again.' };
  }
};

const resolver = new Resolver();
resolver.define('getSettings', safe(getSettings));
resolver.define('saveSettings', safe(({ payload, context }) => saveSettings(payload, context)));

export const handler = resolver.getDefinitions();
