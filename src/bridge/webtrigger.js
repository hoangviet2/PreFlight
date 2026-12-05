import { kvs } from '@forge/kvs';
import { addRuleEventOnce, getRuleByCode, listRules } from '../db/rules.js';
import { sign, verify } from './sign.js';

const text = (statusCode, message) => ({
  statusCode,
  headers: { 'Content-Type': ['text/plain'] },
  body: message,
});

// Header values arrive as arrays; header names are lower-case.
const header = (req, name) => req.headers?.[name]?.[0];

const TYPES = ['shown', 'hit', 'pass_after_hit', 'acknowledged'];
const str = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;

// Returns the validated events, or null when any part of the body is invalid.
function parseEvents(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const events = data?.events;
  if (!Array.isArray(events) || events.length < 1 || events.length > 50) return null;
  const ok = events.every((e) => e && TYPES.includes(e.type) && str(e.ruleCode, 64) && str(e.ref, 200));
  return ok ? events.map(({ ruleCode, type, ref }) => ({ ruleCode, type, ref })) : null;
}

async function insertEvents(events) {
  let inserted = 0;
  for (const e of events) {
    const rule = await getRuleByCode(e.ruleCode);
    if (!rule) continue;
    // Actor is set here, never taken from the payload.
    if (await addRuleEventOnce({ ruleId: rule.id, type: e.type, actorType: 'system', actorId: null, ref: e.ref })) {
      inserted += 1;
    }
  }
  return { inserted };
}

// Jira side: returns approved rules (GET) or stores rule events (POST) to a request signed with the shared secret.
export async function rulesWebtrigger(req) {
  // The secret from the Jira settings page wins; the Forge variable is the dev fallback.
  const secret = (await kvs.getSecret('bridge-secret')) || process.env.PREFLIGHT_BRIDGE_SECRET;
  const ok = verify(secret, header(req, 'x-preflight-timestamp'), req.body ?? '', header(req, 'x-preflight-signature'));
  if (!ok) return text(401, 'Unauthorized');
  let body;
  if (req.method === 'POST') {
    const events = parseEvents(req.body ?? '');
    if (!events) return text(400, 'Bad request');
    try {
      body = JSON.stringify(await insertEvents(events));
    } catch {
      return text(500, 'Could not store events');
    }
  } else {
    try {
      body = JSON.stringify({ rules: await listRules({ status: 'approved' }) });
    } catch {
      return text(500, 'Could not load rules');
    }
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
