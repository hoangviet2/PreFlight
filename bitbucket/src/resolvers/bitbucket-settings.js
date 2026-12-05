import Resolver from '@forge/resolver';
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

// Never returns the secret, only whether one is saved. The page is in workspace settings, which only admins can open.
async function getSettings() {
  const [url, secret] = await Promise.all([kvs.get('bridge-url'), kvs.getSecret('bridge-secret')]);
  return { url: url ?? null, secretSet: Boolean(secret) };
}

async function saveSettings({ url, secret } = {}) {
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
resolver.define('saveSettings', safe(({ payload }) => saveSettings(payload)));

export const handler = resolver.getDefinitions();
