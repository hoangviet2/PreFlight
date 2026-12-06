// Pure: counts near misses from rule events. No I/O.
// DB timestamps are 'YYYY-MM-DD HH:MM:SS' in UTC.
const ms = (v) => (typeof v === 'string' && v.length === 19 ? Date.parse(`${v.replace(' ', 'T')}Z`) : new Date(v).getTime());

export function computeNearMisses(events, { since, until } = {}) {
  const from = since == null ? -Infinity : ms(since);
  const to = until == null ? Infinity : ms(until);
  const misses = [];
  const groups = new Map();
  for (const e of events ?? []) {
    const key = e.ruleId ?? e.ruleCode;
    if (e.type === 'near_miss' && e.actorType === 'ai') {
      misses.push({ e, kind: 'ai', at: ms(e.createdAt) });
    } else if (['hit', 'shown', 'pass_after_hit'].includes(e.type) && typeof e.ref === 'string') {
      const [pr, commit] = e.ref.split('@');
      const g = `${key}\u0000${pr}`;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push({ e, commit, t: ms(e.createdAt) });
    }
  }
  for (const list of groups.values()) {
    const hitCommits = new Set(list.filter((x) => x.e.type === 'hit').map((x) => x.commit));
    // Earliest pass: a stored pass_after_hit, or a shown at a hit-free commit after a hit at another commit.
    const pass = list
      .filter(
        (x) =>
          x.e.type === 'pass_after_hit' ||
          (x.e.type === 'shown' &&
            !hitCommits.has(x.commit) &&
            list.some((h) => h.e.type === 'hit' && h.commit !== x.commit && h.t < x.t)),
      )
      .sort((a, b) => a.t - b.t)[0];
    if (pass) misses.push({ e: pass.e, kind: 'human', at: pass.t });
  }
  const inWindow = misses.filter((m) => m.at >= from && m.at <= to).sort((a, b) => b.at - a.at);
  const human = inWindow.filter((m) => m.kind === 'human').length;
  const recent = inWindow.slice(0, 10).map(({ e, kind, at }) => ({
    ...(e.ruleId != null ? { ruleId: e.ruleId } : { ruleCode: e.ruleCode }),
    kind,
    ref: e.ref,
    at: new Date(at).toISOString(),
  }));
  return { total: inWindow.length, human, ai: inWindow.length - human, recent };
}

// Pure: 30-day totals plus a count per ruleId. Events without a ruleId count only toward the totals.
export function summarizeNearMisses(events, now) {
  const opts = { since: new Date(now - 30 * 864e5).toISOString(), until: new Date(now).toISOString() };
  const { total, human, ai } = computeNearMisses(events, opts);
  const groups = new Map();
  for (const e of events ?? []) if (e.ruleId != null) groups.set(e.ruleId, [...(groups.get(e.ruleId) ?? []), e]);
  const byRule = {};
  for (const [id, list] of groups) {
    const n = computeNearMisses(list, opts).total;
    if (n) byRule[id] = n;
  }
  return { total, human, ai, byRule };
}
