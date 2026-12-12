import React from 'react';
import { Box, Heading, Inline, Link, Lozenge, Stack, Text, User, xcss } from '@forge/react';

const EMPTY = '—';
const APPEARANCE = { draft: 'inprogress', approved: 'success', rejected: 'removed', stale: 'moved' };
const cardStyle = xcss({ borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid', borderRadius: 'border.radius', padding: 'space.200' });

const list = (v) => (Array.isArray(v) && v.length ? v.join(', ') : EMPTY);
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : EMPTY);

// Pure formatting, exported for tests. Any missing field becomes EMPTY.
export function formatRule(rule) {
  const r = rule ?? {};
  const c = r.check ?? {};
  return {
    title: [r.code, r.title].filter(Boolean).join(' · ') || EMPTY,
    why: r.why || EMPTY,
    status: r.status || EMPTY,
    trust: typeof r.trust === 'number' && !Number.isNaN(r.trust) ? `${Math.round(r.trust * 100)}%` : EMPTY,
    // Bridged rules carry no targets rows; their globs are check.files.
    targets: list(r.targets?.length ? r.targets.map((t) => t?.pathGlob).filter(Boolean) : c.files),
    sources: (r.sources ?? []).filter(Boolean).map((s) => ({ label: [s.sourceType, s.sourceRef].filter(Boolean).join(': ') || EMPTY, url: s.url })),
    // Empty lists are left out: "Block · Must contain: x", or just "Warn".
    check: [
      cap(c.action),
      c.must_contain?.length && `Must contain: ${list(c.must_contain)}`,
      c.must_not_contain?.length && `Must not contain: ${list(c.must_not_contain)}`,
    ]
      .filter(Boolean)
      .join(' · '),
    owner: r.ownerAccount || null,
    approvedBy: r.status === 'approved' ? r.approvedBy || null : null,
    approvedAt: r.status === 'approved' ? r.approvedAt || EMPTY : null,
  };
}

const Field = ({ label, children }) => (
  <Inline space="space.100" shouldWrap>
    <Text weight="bold">{label}</Text>
    {children}
  </Inline>
);

export const RuleCard = ({ rule, related, nearMisses, children }) => {
  const f = formatRule(rule);
  return (
    <Box xcss={cardStyle}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Heading size="small" id={`rule-${rule.id}`}>{f.title}</Heading>
          <Lozenge appearance={APPEARANCE[f.status] ?? 'default'}>{cap(f.status)}</Lozenge>
        </Inline>
        <Text>{f.why}</Text>
        <Field label="Sources">
          {f.sources.length ? f.sources.map((s, i) => (s.url ? <Link key={i} href={s.url}>{s.label}</Link> : <Text key={i}>{s.label}</Text>)) : <Text>{EMPTY}</Text>}
        </Field>
        {Array.isArray(related) && related.length > 0 && (
          <Field label="Related work">
            {related.map((w) => <Link key={w.url} href={w.url}>{`${w.key} · ${w.summary}`}</Link>)}
          </Field>
        )}
        {/* "No owner", not EMPTY: a shipped acceptance criterion of issue #84 (PR #88). */}
        <Field label="Owner">{f.owner ? <User accountId={f.owner} /> : <Text>No owner</Text>}</Field>
        <Field label="Targets"><Text>{f.targets}</Text></Field>
        <Field label="Check"><Text>{f.check}</Text></Field>
        <Field label="Trust"><Text>{f.trust}</Text></Field>
        {/* undefined hides the row (issue panel, admin page); null shows EMPTY while counts load or fail. */}
        {nearMisses !== undefined && <Field label="Near misses"><Text>{typeof nearMisses === 'number' ? String(nearMisses) : EMPTY}</Text></Field>}
        {f.approvedAt !== null && (
          <Field label="Approved">
            {f.approvedBy ? <User accountId={f.approvedBy} /> : <Text>{EMPTY}</Text>}
            <Text>{f.approvedAt}</Text>
          </Field>
        )}
        {children}
      </Stack>
    </Box>
  );
};
