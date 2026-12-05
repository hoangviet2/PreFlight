import { listRules } from '../db/rules.js';
import { sign, verify } from './sign.js';

const text = (statusCode, message) => ({
  statusCode,
  headers: { 'Content-Type': ['text/plain'] },
  body: message,
});

// Header values arrive as arrays; header names are lower-case.
const header = (req, name) => req.headers?.[name]?.[0];

// Jira side: returns approved rules to a request signed with the shared secret.
export async function rulesWebtrigger(req) {
  const secret = process.env.PREFLIGHT_BRIDGE_SECRET;
  const ok = verify(secret, header(req, 'x-preflight-timestamp'), req.body ?? '', header(req, 'x-preflight-signature'));
  if (!ok) return text(401, 'Unauthorized');
  let body;
  try {
    body = JSON.stringify({ rules: await listRules({ status: 'approved' }) });
  } catch {
    return text(500, 'Could not load rules');
  }
  const timestamp = String(Date.now());
  return {
    statusCode: 200,
    headers: {
      'Content-Type': ['application/json'],
      'x-preflight-timestamp': [timestamp],
      'x-preflight-signature': [sign(secret, timestamp, body)],
    },
    body,
  };
}
