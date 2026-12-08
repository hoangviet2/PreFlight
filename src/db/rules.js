import { randomUUID } from 'node:crypto';
import { sql } from '@forge/sql';

// Columns updateRule may set. Column names in SQL come only from this map.
const UPDATABLE = {
  title: 'title',
  why: 'why',
  ownerAccount: 'owner_account',
  status: 'status',
  check: 'check_json',
  trust: 'trust',
  approvedBy: 'approved_by',
  approvedAt: 'approved_at',
};

const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

async function query(statement, ...params) {
  const result = await sql.prepare(statement).bindParams(...params).execute();
  return result.rows;
}

function toRule(row) {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    why: row.why,
    ownerAccount: row.owner_account,
    status: row.status,
    check: JSON.parse(row.check_json),
    trust: Number(row.trust),
    createdBy: row.created_by,
    createdAt: row.created_at,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    isDemo: Boolean(row.is_demo),
  };
}

const isDuplicate = (err) => /duplicate/i.test(String(err?.message ?? err));

// Next sequential code. Starts at PF-12 so it clears the seeder's PF-3/7/11; 6-char random legacy codes never count.
async function nextCode() {
  const rows = await query("SELECT code FROM rules WHERE code LIKE 'PF-%'");
  const max = Math.max(11, ...rows.map((r) => Number(/^PF-(\d{1,5})$/.exec(r.code)?.[1] ?? 0)));
  return `PF-${max + 1}`;
}

export async function createRule(rule) {
  const id = randomUUID();
  const createdAt = now();
  // Retry on a duplicate code: two concurrent creates can compute the same max + 1.
  for (let attempt = 1; ; attempt++) {
    try {
      await query(
        'INSERT INTO rules (id, code, title, why, owner_account, status, check_json, trust, created_by, created_at, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id,
        rule.code ?? (await nextCode()),
        rule.title,
        rule.why,
        rule.ownerAccount ?? null,
        rule.status ?? 'draft',
        JSON.stringify(rule.check),
        rule.trust ?? 0.8,
        rule.createdBy,
        createdAt,
        rule.isDemo ?? false,
      );
      break;
    } catch (err) {
      if (rule.code || attempt >= 3 || !isDuplicate(err)) throw err;
    }
  }
  for (const t of rule.targets ?? []) {
    await query('INSERT INTO rule_targets (rule_id, path_glob, service) VALUES (?, ?, ?)', id, t.pathGlob, t.service ?? null);
  }
  for (const s of rule.sources ?? []) {
    await query(
      'INSERT INTO rule_sources (rule_id, source_type, source_ref, url) VALUES (?, ?, ?, ?)',
      id,
      s.sourceType,
      s.sourceRef,
      s.url ?? null,
    );
  }
  return getRuleById(id);
}

export async function getRuleById(id) {
  const [row] = await query('SELECT * FROM rules WHERE id = ?', id);
  if (!row) return null;
  const targets = await query('SELECT path_glob, service FROM rule_targets WHERE rule_id = ?', id);
  const sources = await query('SELECT source_type, source_ref, url FROM rule_sources WHERE rule_id = ?', id);
  return {
    ...toRule(row),
    targets: targets.map((t) => ({ pathGlob: t.path_glob, service: t.service })),
    sources: sources.map((s) => ({ sourceType: s.source_type, sourceRef: s.source_ref, url: s.url })),
  };
}

export async function getRuleByCode(code) {
  const [row] = await query('SELECT * FROM rules WHERE code = ?', code);
  return row ? toRule(row) : null;
}

export async function listRules({ status } = {}) {
  const rows = status
    ? await query('SELECT * FROM rules WHERE status = ? ORDER BY created_at DESC', status)
    : await query('SELECT * FROM rules ORDER BY created_at DESC');
  return rows.map(toRule);
}

// Drafts the agent sourced from one Jira issue.
export async function listDraftRulesForIssue(issueKey) {
  const rows = await query(
    `SELECT DISTINCT r.* FROM rules r JOIN rule_sources s ON s.rule_id = r.id
     WHERE r.status = 'draft' AND s.source_type = 'jira' AND s.source_ref = ? ORDER BY r.created_at DESC`,
    issueKey,
  );
  return rows.map(toRule);
}

export async function updateRule(id, fields) {
  const keys = Object.keys(fields);
  const unknown = keys.filter((k) => !Object.hasOwn(UPDATABLE, k));
  if (unknown.length) throw new Error(`Cannot update rule fields: ${unknown.join(', ')}`);
  if (!keys.length) return getRuleById(id);
  const values = keys.map((k) => (k === 'check' ? JSON.stringify(fields[k]) : fields[k]));
  await query(`UPDATE rules SET ${keys.map((k) => `${UPDATABLE[k]} = ?`).join(', ')} WHERE id = ?`, ...values, id);
  return getRuleById(id);
}

export async function addRuleEvent(event) {
  const id = randomUUID();
  const createdAt = now();
  await query(
    'INSERT INTO rule_events (id, rule_id, type, actor_type, actor_id, ref, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    event.ruleId,
    event.type,
    event.actorType,
    event.actorId ?? null,
    event.ref ?? null,
    event.detail ?? null,
    createdAt,
  );
  return { ...event, id, createdAt };
}

// Skips the insert when the same (rule_id, type, ref) is already stored. Returns true when inserted.
export async function addRuleEventOnce(event) {
  const [dup] = await query(
    'SELECT id FROM rule_events WHERE rule_id = ? AND type = ? AND ref = ? LIMIT 1',
    event.ruleId,
    event.type,
    event.ref,
  );
  if (dup) return false;
  await addRuleEvent(event);
  return true;
}

// One lesson_sources row per source_ref. True only when this call inserted it.
export async function addLessonSourceOnce({ sourceType, sourceRef, url }) {
  const [dup] = await query('SELECT id FROM lesson_sources WHERE source_ref = ? LIMIT 1', sourceRef);
  if (dup) return false;
  try {
    await query(
      "INSERT INTO lesson_sources (id, source_type, source_ref, url, status, created_at) VALUES (?, ?, ?, ?, 'new', ?)",
      randomUUID(),
      sourceType,
      sourceRef,
      url,
      now(),
    );
  } catch (err) {
    if (isDuplicate(err)) return false;
    throw err;
  }
  return true;
}

const toEvent = (r) => ({
  id: r.id,
  ruleId: r.rule_id,
  type: r.type,
  actorType: r.actor_type,
  actorId: r.actor_id,
  ref: r.ref,
  detail: r.detail,
  createdAt: r.created_at,
});

export async function listRuleEvents(ruleId) {
  return (await query('SELECT * FROM rule_events WHERE rule_id = ? ORDER BY created_at DESC', ruleId)).map(toEvent);
}

// ponytail: unbounded read; add a created_at filter if rule_events grows large.
export async function listAllRuleEvents() {
  return (await query('SELECT * FROM rule_events')).map(toEvent);
}

// Removes seeded rules and their child rows. Scoped to is_demo so real rules are never touched.
export async function deleteDemoRules() {
  for (const table of ['rule_targets', 'rule_sources', 'rule_events']) {
    await query(`DELETE FROM ${table} WHERE rule_id IN (SELECT id FROM rules WHERE is_demo = ?)`, true);
  }
  await query('DELETE FROM rules WHERE is_demo = ?', true);
}

export async function listSourceRefs() {
  const rows = await query('SELECT DISTINCT source_ref FROM rule_sources');
  return rows.map((r) => r.source_ref);
}
