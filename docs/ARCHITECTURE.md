# ARCHITECTURE.md — Preflight

Everything marked **VERIFY** must be confirmed (Forge MCP server or a spike) before building on it. Update this file when confirmed.

## 1. Big picture

```
LESSON SOURCES                         PREFLIGHT CORE                              WHERE RULES SHOW UP
─────────────────                      ─────────────────────────                   ─────────────────────────
Jira incident / reopened bug ─┐                                                    ┌─ Bitbucket PR card + merge check
Confluence postmortem ────────┤        Rovo agent "Preflight"                      ├─ AI coding tools (rovo:mcp, two-way)
Slack thread (TWG connector) ─┼──────► drafts rule + check ──► owner approves ──►  ├─ Rovo chat / Rovo app for Slack
Bitbucket revert PR ──────────┤        (create_draft_rule)     (issue panel,       ├─ Jira issue panel + library page
AI assistant (propose_rule) ──┤                                  batch page)       └─ Near-miss counter
Manual "Make this a rule" ────┘                                      │
                                                                     ▼
                                                   Rule store: Forge SQL (source of truth)
                                                   + Teamwork Graph (publish + read context)
                                     ↻ new mistakes (human or AI) become new lessons
```

## 2. Modules (target) — see `docs/manifest.draft.yml`

| Concern | Module(s) | Product | Status |
|---|---|---|---|
| Preflight agent | `rovo:agent` | Rovo | confirmed fields: key, name, description, icon, prompt, conversationStarters, actions, skills, followUpPrompt |
| Agent + MCP tools | `action` (×N) | Rovo | confirmed: key, name, function, actionVerb, description, inputs |
| MCP exposure | `rovo:mcp` (max 1 per app, ≤ 50 tools) | Rovo | Preview; external clients need admin enablement |
| Rule approval on issue | `jira:issuePanel` (UI Kit) | Jira | standard |
| Library, batch approval, near-miss counter | `jira:globalPage` (UI Kit) | Jira | standard |
| Seeder + settings | `jira:adminPage` (UI Kit) | Jira | standard |
| PR card | `bitbucket:repoPullRequestCard` (UI Kit) | Bitbucket | confirmed module name |
| Merge check | `bitbucket:mergeCheck` | Bitbucket | confirmed; requires `read:pullrequest:bitbucket`; workspace admin must enable custom merge checks; the app can't enable the check itself, so the Bitbucket settings page shows the steps |
| PR comment | `trigger` (`avi:bitbucket:created:pullrequest`, `avi:bitbucket:updated:pullrequest`) | Bitbucket | confirmed events; runs under `read:pullrequest:bitbucket` |
| Lesson listeners | `trigger` | Jira / Confluence / Bitbucket | confirmed, see section 8 |
| Background jobs | `consumer` + `@forge/events` Queue; `scheduledTrigger` | platform | standard |
| Storage | `sql` (Forge SQL) | platform | standard; migrations via `migrationRunner` |
| TWG read | `api.asUser().requestTeamworkGraph(query)` (GraphQL) | platform | Preview API |
| TWG write | `graph:connector` + `@forge/teamwork-graph` | platform | VERIFY: live-site spike, RISK_CHECKS step 2 (connector is for external data; whether it can carry our own rules is not settled by docs) |

Two Forge apps: the Jira app (repo root `manifest.yml`, `src/`) is installed on the Jira site; the Bitbucket app (`bitbucket/manifest.yml`, `bitbucket/src/`) is installed on the Bitbucket workspace. One app can't hold both (`Workspace scopes can not be used with site scopes`). Bitbucket code imports shared modules from `src/` as `../../../src/...`.

## 3. ⚠️ Critical design question: Jira site vs Bitbucket workspace

Forge storage is per **installation**. A Jira site installation and a Bitbucket workspace installation are likely **separate installations with separate Forge SQL databases**. Rules approved in Jira might not be visible to the Bitbucket merge check. **RISK_CHECKS step 3 must settle this on day 1.**

Options, in order of preference:

| Option | How | Pros | Cons |
|---|---|---|---|
| A. Shared store works | If cross-product install shares storage | Simplest | Unlikely; VERIFY: live-site spike, RISK_CHECKS step 3 |
| B. Web trigger bridge **(chosen)** | Jira install exposes a `webtrigger` returning approved rules (JSON, signed with a shared secret). Bitbucket workspace settings page stores URL + secret. Bitbucket functions fetch rules (egress to the web trigger domain) and cache them. Near-miss events posted back the same way. | Works with standard Forge features | Admin setup step; egress permission; secret management |
| C. Rules in repo | Approved rules are exported as `.preflight/rules.yml`, committed to the repo (by a human or via a generated PR). Bitbucket side reads the file at the PR's commit. | Transparent, versioned, works offline | Needs a sync step; less "magic" |
| D. TWG as bridge | Bitbucket side queries published rules via the Teamwork Graph | Elegant, fits theme | Depends on TWG write + query (Preview) |

**Decision: B.** `src/bridge/webtrigger.js` (Jira app) returns approved rules with their sources (loaded with `getRuleById`, like `get_rules`); `bridge/fetchRules.js` in the Bitbucket app (`bitbucket/src/`) fetches, verifies and caches them. Requests and responses are HMAC-SHA256 signed over `timestamp.body` with a 5-minute replay window. Each install is connected through settings pages: a Jira admin copies the web trigger URL and a generated secret from the Bitbucket connection section of the Preflight rules page; a Bitbucket workspace admin pastes them into Workspace settings > Preflight settings. Both ends read per-install storage first and fall back to the Forge variables (dev setup). C stays the manual fallback.

Events: the same `rules-bridge` trigger accepts a signed `POST` with `{ events: [{ ruleCode, type, ref }] }` (`postRuleEvents` on the Bitbucket side). Any violation rejects the whole request with 400: 1-50 events, `type` in `shown|hit|pass_after_hit|acknowledged`, `ruleCode` 1-64 chars, `ref` 1-200 chars; unknown keys are ignored. `actor_type` is always set server-side to `system`. Unknown rule codes are skipped; a row with the same `(rule_id, type, ref)` is not inserted again (`addRuleEventOnce`). Returns signed `{ inserted }`.

## 4. Data model (Forge SQL, MySQL dialect)

```sql
CREATE TABLE IF NOT EXISTS rules (
  id            VARCHAR(36)  PRIMARY KEY,
  code          VARCHAR(16)  NOT NULL UNIQUE,         -- PF-7; new rules get sequential PF-n from PF-12 (max + 1, retried on duplicate)
  title         VARCHAR(200) NOT NULL,
  why           TEXT         NOT NULL,
  owner_account VARCHAR(128),
  status        VARCHAR(16)  NOT NULL DEFAULT 'draft', -- draft|approved|rejected|stale
  check_json    TEXT         NOT NULL,                 -- {files, must_contain, must_not_contain, action}
  trust         DECIMAL(3,2) NOT NULL DEFAULT 0.80,
  created_by    VARCHAR(16)  NOT NULL,                 -- human|agent|ai_assistant|seed
  created_at    DATETIME     NOT NULL,
  approved_by   VARCHAR(128),
  approved_at   DATETIME,
  is_demo       BOOLEAN      NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS rule_targets (
  rule_id   VARCHAR(36)  NOT NULL,
  path_glob VARCHAR(300) NOT NULL,
  service   VARCHAR(100),
  INDEX (rule_id)
);

CREATE TABLE IF NOT EXISTS rule_sources (
  rule_id     VARCHAR(36)  NOT NULL,
  source_type VARCHAR(20)  NOT NULL,   -- incident|postmortem|slack_thread|revert|reopened_bug|ai_proposal|manual
  source_ref  VARCHAR(200) NOT NULL,   -- PAY-219, page id, channel, PR id
  url         VARCHAR(500),
  INDEX (rule_id)
);

CREATE TABLE IF NOT EXISTS rule_events (
  id         VARCHAR(36)  PRIMARY KEY,
  rule_id    VARCHAR(36)  NOT NULL,
  type       VARCHAR(20)  NOT NULL,    -- shown|hit|pass_after_hit|near_miss|acknowledged|dismissed
  actor_type VARCHAR(16)  NOT NULL,    -- human|ai_assistant|system
  actor_id   VARCHAR(128),
  ref        VARCHAR(200),             -- PR id, issue key
  detail     TEXT,
  created_at DATETIME     NOT NULL,
  INDEX (rule_id), INDEX (type), INDEX (created_at)
);

CREATE TABLE IF NOT EXISTS lesson_sources (
  id          VARCHAR(36)  PRIMARY KEY,
  source_type VARCHAR(20)  NOT NULL,
  source_ref  VARCHAR(200) NOT NULL UNIQUE,
  url         VARCHAR(500),
  status      VARCHAR(16)  NOT NULL DEFAULT 'new',  -- new|drafted|ignored
  created_at  DATETIME     NOT NULL
);
```

Migrations: queue DDL with `migrationRunner` (from `@forge/sql`), run from an async event consumer on install/upgrade (up to 15 min runtime), wrap in retry with a 60 s timeout, keep DDL idempotent.

`rule_events` also holds `trust_decay` markers (`actor_type` `system`, `ref` = the counted `acknowledged` event id) written by the daily trust job so each event lowers trust once.

Code: DDL in `src/db/schema.js`, `runMigrations` in `src/db/migrations.js`, rule/event helpers in `src/db/rules.js`. Trigger `lifecycle-migrate` (`avi:forge:installed:app`, `avi:forge:upgraded:app`, function `onLifecycle`) pushes `{ type: 'migrate' }` to queue `preflight-jobs`; consumer `jobs-consumer` (function `jobsHandler`) runs the migrations. Confirmed by `forge lint`.

Global page "Preflight rules" (`jira:globalPage`, resolver `src/resolvers/jira-global-page.js`): `listRules`, `createRule`, `updateCheck`, `approveRule`, `rejectRule`, `approveRules`, `rejectRules` (batch: 1-50 draft ids, each processed independently and sequentially; returns `{ succeeded, failed }`). All go through `src/db/` (parameterized SQL) and `validateRule`; approver is `context.accountId`, never the payload; only drafts can be changed. Forge SQL is app-scoped, so no extra scope is needed. UI uses the shared `src/shared/RuleCard.jsx`.

Admin page "Preflight demo data" (`jira:adminPage`, resolver `src/resolvers/jira-admin-page.js`): `listProjects`, `loadDemoData`, `removeDemoData`, all Jira-admin only (`adminOnly`/`safe` in `src/resolvers/shared.js`). Load creates the `docs/DEMO_DATA.md` §1 issues (label `preflight-demo`) as the user and the §3 rules as `is_demo` drafts owned by the person who ran the seeder, skipping what exists; Remove deletes label-matched issues and `deleteDemoRules()`; a 403 on an issue delete is reported as a missing **Delete issues** permission in that issue's project. Content lives in `src/seed/demoData.js`.

Forge SQL limits to remember: 1 GiB per install (production), 150 DML req/s, SELECT timeout 5 s.

## 5. Check engine (`src/checks/`) — pure, unit-tested

Input: rule `check`, list of changed files with diff hunks, a function to fetch a file at the source commit.

```
for each approved rule:
  matched = changedFiles.filter(f => check.files.some(g => minimatch(f.path, g)))
  if matched is empty: skip (not shown)
  for each matched file:
    for each pattern in must_contain:
      content = fetchFileAtSourceCommit(file.path)   # full file
      if !regex(pattern).test(content): FAIL "file no longer contains <pattern>"
    for each pattern in must_not_contain:
      for each added line in diff:
        if regex(pattern).test(line): FAIL "line N adds <pattern>"
  result = PASS | FAIL(reasons[]) ; severity = check.action
```

Rules:
- Regexes are validated at approval time; compile with a timeout guard (reject catastrophic patterns: limit length, no nested quantifiers).
- Cap: 50 changed files, 300 KB per file fetched; beyond that, show "partial check".
- Output is **explainable**: rule code, file, line (when known), the pattern, and why it matters.

Bitbucket REST (via `api.asApp().requestBitbucket(route\`...\`)`):
- PR: `/2.0/repositories/{workspace}/{repo_slug}/pullrequests/{id}`
- Diffstat: `/2.0/repositories/{workspace}/{repo_slug}/pullrequests/{id}/diffstat`
- Diff: `/2.0/repositories/{workspace}/{repo_slug}/pullrequests/{id}/diff`
- File at commit: `/2.0/repositories/{workspace}/{repo_slug}/src/{commit}/{path}`

Client: `bitbucket/client.js` in the Bitbucket app (`bitbucket/src/`) (typed `{ ok, ... }` results, never throws, 10 s timeout, caps above). `bitbucket/parseDiff.js` turns the diff into `[{ path, addedLines: [{ line, text }] }]` (new-file line numbers; deleted and binary files omitted).

PR card: `resolvers/bitbucket-pr-card.js` in the Bitbucket app (`getPrChecks`) reads workspace/repo/PR id from the Forge context only, then bridge rules (`getBridgedRules`) → client (PR, diffstat, diff, file at source commit) → `evaluateRules`, and returns one worst outcome per matching rule. `RuleCard` leads with that result: a passing rule is one line; any other shows its reasons, why and sources, with the rest behind a closed "Rule details" toggle. The engine words the reasons in plain English (it quotes plain-text patterns and never shows a regex), and `countLine` builds the count line for both the card and the PR comment. The 008 client only uses `asApp` (`requestBitbucket` from a resolver), so the card reads PR content as the app; it only shows rule results, never raw file content. On an `ok` card it posts a `shown` event per rule and a `hit` per non-PASS rule with `ref = <repoUuid>/pr/<prId>@<sourceCommit>`; failures are swallowed. `pass_after_hit` is not emitted by the stateless card: `computeNearMisses` (`src/checks/nearMiss.js`) derives it from a hit at one commit followed by a hit-free `shown` at a later commit. The Jira rules page reads 30-day totals and per-rule counts through the `getNearMisses` resolver (`summarizeNearMisses` over `listAllRuleEvents`).

Merge check returns `{ success: boolean, message?: string }`; `success: false` blocks the merge, and a thrown exception counts as a failure (https://developer.atlassian.com/platform/forge/manifest-reference/modules/bitbucket-merge-check/, "Response payload").

Merge check: `merge-check.js` in the Bitbucket app ("Preflight rules", triggers `on-merge` and `on-reviewer-status-changed`) reads workspace/repo/PR ids from the event only and reuses the card's `evaluatePr`. It blocks when a `block` rule has outcome `FAIL`, unless the rule's `ownerAccount` approved the PR (`getPullRequest` returns `approvers`). Rules-page rules default `ownerAccount` to the creator (`createRule`); approving an ownerless draft (`approveOne`) makes the approver its owner; and `setOwner` changes it on any status, only for the current owner or a Jira admin (`isJiraAdmin`); the page shows "Change owner" only to them. The Jira `context.accountId` and Bitbucket `participants[].user.account_id` are both the Atlassian account id, so no mapping is needed (**VERIFY**: not confirmed in Forge docs yet). The message lists `<code> <title>: <first reason>`, capped at 1000 chars. It posts one `hit` per blocking rule (failures swallowed). Any degraded path (bridge error, PR too large, Bitbucket failure, exception, 9 s timeout; **VERIFY**: Bitbucket's own merge check limit is undocumented) passes with a "couldn't check" message, so a broken bridge never freezes merges.

PR comment: `pr-comment.js` in the Bitbucket app runs on PR created and on PR updated only when `changes.sourceBranch` is set (a new commit), so its own edits and other updates can't loop. It reads ids from the event only, reuses `evaluatePr`, and `buildComment` (pure) turns the result into markdown: a failed / warnings / passed summary, then each rule's code, title, outcome, action, reasons (in code spans, backticks stripped) and why. It posts the comment as the app and keeps its id in KVS (`pr-comment:<repo uuid without braces>:<pr id>`); later pushes `PUT` that comment, and a 404 posts a new one. Any failure is logged and the trigger returns; it posts no rule events. Anyone who can view the PR sees the comment, including visitors without the app. **VERIFY** on a real workspace: the comment author shows as the app, and the app can edit its own comment.

## 6. Actions (Rovo agent + MCP tools)

`rovo:mcp` exposes existing `action` modules as tools; the agent uses the same actions.

| Action key | Verb | Inputs | Used by | Does |
|---|---|---|---|---|
| `get-rules` | GET | `files` (string, comma-separated paths) | agent, MCP | Approved rules whose targets match |
| `report-near-miss` | CREATE | `ruleCode`, `summary`, `ref` | MCP | Logs AI near miss event |
| `propose-rule` | CREATE | `title`, `why`, `paths`, `sourceRef` | MCP, agent | Creates a **draft** (ai_proposal source) |
| `list-lesson-sources` | GET | `since` (optional) | agent | Postmortems/incidents/reverts not yet drafted |
| `read-lesson-source` | GET | `sourceRef` | agent | Returns text of a postmortem/issue for the agent to reason over |
| `create-draft-rule` | CREATE | `title`, `why`, `paths`, `mustContain`, `mustNotContain`, `action`, `sourceRefs` | agent | Validates + stores draft; rejects `mustContain` on a broad glob (last segment starts with `*`). Owner is the invoking user's `accountId` from the action context, else unassigned (**VERIFY** on the demo site) |
| `explain-rule` | GET | `ruleCode` | agent | Rule card as text, with sources |

Lesson sources: `list-lesson-sources` searches Jira incidents and reopened bugs (falling back to plain bug queries on sites without them) and Confluence pages labelled `postmortem` (`asUser`, CQL), and skips keys already cited by a rule (pages by their first Jira key, `linkedIssue`). If Confluence fails, the Jira sources still come back. `read-lesson-source` takes a Jira issue key or `confluence:<pageId>` and returns plain text. Rules still cite Jira keys only. Slack and reverted PRs come later.

Input types: `string`, `integer`, `number`, `boolean`; no arrays (https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/). Use comma-separated strings for lists.

Agent prompt essentials (in `src/agent/prompt.txt`):
- You turn lessons into **short, specific, checkable** rules. One rule = one mistake.
- Always cite sources. Never approve. Prefer `must_contain` / `must_not_contain` checks on the narrowest file glob.
- If a lesson can't be checked by text patterns, create the rule with `action: warn` and an empty check, and say so.

## 7. Teamwork Graph

- **Read (P0, built):** `getRelatedWork` in `src/resolvers/jira-global-page.js` calls `api.asUser().requestTeamworkGraph` with the curated query `jiraWorkItemLinkedExternalPullRequests` (https://developer.atlassian.com/platform/teamwork-graph/curated-queries/; raw `cypherQuery` is unavailable to new apps) for each rule's Jira source issues, and the global page shows the PRs as "Related work" on rule cards. Issue ARIs are passed only as variables; 5 s timeout; failure shows nothing.
- **Read (P0):** `api.asUser().requestTeamworkGraph(gql)` from backend functions to enrich rule cards (related work items, owner). GraphQL API, Preview.
- **Write (P1), built, live push VERIFY:** `graph:connector` `preflight-rules-connector` (root manifest), object type `atlassian:document`, SDK `@forge/teamwork-graph` (`graph.setObjects`). `approveRule` and batch `approveRules` (via `approveOne` in `src/resolvers/shared.js`) call `publishRule` (`src/graph/publish.js`) after the rule is approved: one document per rule, id `preflight-rule-<id>` (upsert on every publish), title, plain-text check + why, owner account id, URL to the global page. `setObjects` needs a `connectionId`; `onGraphConnectionChange` (the connector's `datasource.onConnectionChange`) saves it in KVS `graph-connection-id` (event shape VERIFY). A failure is logged, saved as `{ message, at }` in KVS `graph-publish-error`, and approval still succeeds; the next successful publish deletes the key.
  - **Scopes:** none new. `forge lint` asks for no scope for `graph:connector` / `setObjects`; KVS uses the existing `storage:app`. VERIFY on a live site that ingestion needs no extra scope.
  - **Visibility:** documents use principal `ATLASSIAN_WORKSPACE` (site-wide), matching the global page where every Jira user can read approved rules.
  - **Connection prerequisite (diagnosed cause of the "not yet searchable" banner):** `publishRule` writes only after a site admin connects the connector, which fires `onGraphConnectionChange` and stores `graph-connection-id`. On a fresh install no connection exists, so every approval publishes nothing and saves "No Teamwork Graph connection yet.". `getGraphStatus` returns `noConnection`, and the admin page banner then names the missing connection and the admin step: Atlassian Administration → Apps → the site → Connected apps → Preflight → View app details → Connections → Connect under "Preflight rules" (path from the repo's `forge-connector` skill; VERIFY on a live site). Rules approved after that are published; rules are enforced either way.
  - **Retire:** `retireRule` (owner or Jira admin, approved rules only) sets the rule to `stale` and calls `unpublishRule`, which deletes the `preflight-rule-<id>` document with `graph.deleteObjectsByExternalId`. Without a connection it does nothing; a failed delete is only logged.
  - Not verified on a live site yet. Out of scope: retries, backfill, deletes on edit.
- **Decision:** read go; write pending the live spike. **Fallback:** if write isn't working by end of day 2, skip it, keep read, rules stay in Forge SQL, and the TWG bonus write-up explains what's read and why.
- Slack context is read **by Rovo** (Atlassian's Slack connector) — the app doesn't call Slack.

## 8. Events / triggers

| Source | Event | Handler |
|---|---|---|
| Jira | `avi:jira:updated:issue` (https://developer.atlassian.com/platform/forge/events-reference/jira/) **Built.** Bug with a changelog status item to `Reopened` (case-insensitive) → `reopened_bug`; Incident with a status change into the `done` category → `incident`; anything else ignored | `onIssueUpdated` (pure filter `src/triggers/issueUpdated.js`) → queue `preflight-jobs` → one `lesson_sources` row per issue key + "Draft a rule?" comment on first insert |
| Confluence | `avi:confluence:created:page` (https://developer.atlassian.com/platform/forge/events-reference/confluence/) (label `postmortem`) | `onPageCreated` → lesson_sources |
| Bitbucket | `avi:bitbucket:fulfilled:pullrequest` (PR merged; filter title starting "Revert"; needs `read:pullrequest:bitbucket`, https://developer.atlassian.com/platform/forge/events-reference/bitbucket/) | `onPullRequestFulfilled` → lesson_sources |
| Forge | `scheduledTrigger` `trust-decay-daily` (`interval: day`) | `trustDecay` (`src/triggers/trustDecay.js`): each new `acknowledged` event lowers an approved rule's trust by 0.05; below 0.3 → `stale` |
| Bitbucket merge check | triggers `on-merge`, `on-reviewer-status-changed` (`on-code-pushed` also exists, unused) (https://developer.atlassian.com/platform/forge/manifest-reference/modules/bitbucket-merge-check/, "Triggers") | `merge-check.run` |
| Bitbucket PR comment | `avi:bitbucket:created:pullrequest`, `avi:bitbucket:updated:pullrequest` (acts only when `changes.sourceBranch` is set) (https://developer.atlassian.com/platform/forge/events-reference/bitbucket/) | `pr-comment.run` |

Heavy work (history scan, many files) goes to a **Queue → consumer**, never inside a UI resolver.

## 9. Scopes (starting point — trim to what's used; VERIFY each: per-API scopes need the actual calls, check with `get-api-required-scopes` once code exists)

Jira app (root `manifest.yml`):

- Jira: `read:jira-work`, `write:jira-work`, `read:jira-user`
- Declared now: `read:jira-work` (the bridge settings resolver calls `GET /rest/api/3/mypermissions?permissions=ADMINISTER` as the user, so only Jira admins see the URL and secret; `forge lint` names this scope; the demo-data admin page also uses it for project search and JQL search), `write:jira-work` (demo-data admin page creates and deletes the `preflight-demo` issues as the user via `POST`/`DELETE /rest/api/3/issue`; the classic scope covers the delete, so no `delete:issue:jira` is needed), `storage:app` (`@forge/kvs` `setSecret` stores the per-install bridge secret; `kvs.set` stores `bitbucket-connected` once the web trigger gets a validly signed request)
- Confluence (declared; demo seeder and lesson actions, all `asUser`; verified with the Forge MCP `get-api-required-scopes`): `read:space:confluence` (`GET /wiki/api/v2/spaces`, seeder picks space `ENG` or the first global space), `write:page:confluence` (`POST /wiki/api/v2/pages`, seeder creates postmortems), `write:confluence-content` (`POST /wiki/rest/api/content/{id}/label`, seeder labels them `postmortem` + `preflight-demo`; classic scope, the granular `write:label:confluence` is Beta and also needs `read:label:confluence`), `delete:page:confluence` (`DELETE /wiki/api/v2/pages/{id}`, Remove demo data deletes only `preflight-demo` pages whose title is a seeded postmortem title), `search:confluence` (`GET /wiki/rest/api/content/search`, CQL label search for seeded pages and `list-lesson-sources`), `read:page:confluence` (`GET /wiki/api/v2/pages/{id}`, `read-lesson-source`; the seeder also reads existing demo postmortems with it, then re-points them to the picked project's issues with `PUT /wiki/api/v2/pages/{id}` under `write:page:confluence`). Adding them needs `forge install --upgrade` and admin re-consent.
- Teamwork Graph: one granular `read:graph:<object>:<product>` scope per object queried: `read:graph:issue:jira`, `read:graph:page:confluence`, `read:graph:user:atlassian`; no separate base scope named in the docs; calls always run as the user (https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/requestTeamworkGraph/)
- Declared for `getRelatedWork`: `read:graph:issue:jira` (start type of the curated query: the Jira work item) and `read:graph:pull-request:external` (returned type: linked PRs). `read:jira-work` covers its `GET /rest/api/3/issue/{key}` lookup of the issue id for the ARI.
- `read:jira-work` also covers the agent's lesson actions (`list-lesson-sources` JQL search and `read-lesson-source` issue read, both `asUser`).
- `write:jira-work` also covers the "Draft a rule?" comment the issue-updated listener posts `asApp` (`POST /rest/api/3/issue/{key}/comment`). No new scope.
- `rovo:mcp` spike (`get-rules` returning a fixed rule): no extra scope; the handler calls no Atlassian API.
- No external fetch.

Bitbucket app (`bitbucket/manifest.yml`; paths below are under `bitbucket/src/`):

- Bitbucket: `read:pullrequest:bitbucket` (required by mergeCheck; used by `bitbucket/client.js` for PR, diffstat and diff), `read:repository:bitbucket` (used by `bitbucket/client.js` for file at commit, the `src` route), `write:pullrequest:bitbucket` (add reviewer, not yet declared; not needed for the PR comment: the Bitbucket REST spec lists only `read:pullrequest:bitbucket` for `POST`/`PUT .../pullrequests/{id}/comments`, which `postPrComment` and `updatePrComment` in `bitbucket/client.js` call as the app, so the comment adds no scope and no re-consent)
- Workspace: `read:workspace:bitbucket` (settings `saveSettings` calls `GET /2.0/user/workspaces/{workspace}/permission` as the user to require workspace owner; VERIFY with `forge lint` once the app is registered)
- Storage: `storage:app` (used by `bridge/fetchRules.js` via `@forge/kvs` to cache the last good bridged rules, by `pr-comment.js` to keep each PR's comment id, and by the settings page to store the bridge URL and, with `setSecret`, the secret)
- External fetch (option B bridge): `*.hello.atlassian-dev.net` in `permissions.external.fetch.backend`, the Forge web trigger host, so the Bitbucket app can call the Jira app's web trigger. Nothing else is allowed.

Bridge config: the main path is per install. Jira: `getBridgeSettings` / `regenerateBridgeSecret` (admin only) return `webTrigger.getUrl('rules-bridge')` and a `randomBytes(32)` hex secret kept with `kvs.setSecret`. Bitbucket: the `bitbucket:workspaceSettingsMenuPage` (workspace admins only) saves the URL with `kvs.set` (only `https://*.hello.atlassian-dev.net`, no credentials or port) and the secret with `kvs.setSecret`, and never returns the secret. `getBridgeConfig` uses storage when both values are stored, otherwise both env values. Dev fallback: Jira app gets `PREFLIGHT_BRIDGE_SECRET`; Bitbucket app gets the same `PREFLIGHT_BRIDGE_SECRET` plus `PREFLIGHT_BRIDGE_URL` (from `forge webtrigger create -f rules-bridge` in the root). All set with `forge variables set --encrypt`; add `-e production` for production. Steps: `docs/SETUP.md` §7.

## 10. Degradation matrix (judge-proofing)

| Missing on judge site | Behaviour |
|---|---|
| Bitbucket not connected | Rules still drafted/approved; library shows the warning "Connect Bitbucket to enforce checks" until `rulesWebtrigger` receives its first validly signed request, which sets the KVS key `bitbucket-connected`; `get_rules` via MCP still works |
| Rovo off | Library + manual rule creation + PR checks still work; agent features show an explanation |
| External MCP not enabled | Admin page "Use Preflight in AI coding tools" section shows the site-admin step (Connected apps → Preflight → turn on the tools) and says Rovo agents use the rules without it; no MCP client URL until RISK_CHECKS step 4 confirms it |
| TWG read unavailable | Rule cards show no "Related work" field; `getRelatedWork` logs a warning and returns `{ related: {} }` |
| TWG write unavailable | Rules stored in Forge SQL only; admin page shows the warning banner "Approved rules are not yet searchable in Rovo…" while `graph-publish-error` is saved |
| Confluence unavailable | Load demo data inserts the 3 pre-made draft rules (marked pre-made) and the admin page shows a "Confluence is not available" warning with the reason; lesson actions return Jira sources only; Remove reports the page failure and still removes issues and rules |
| Slack not connected | No Slack features; nothing breaks |

## 11. Testing

- Unit (vitest): check engine (globs, regex, added-lines parsing, file fetch mock), rule validation, near-miss detection.
- Integration (manual script in `docs/BUILD_PLAN.md`): seed → draft via agent → approve → PR fails → fix → PR passes → near miss counted → MCP get_rules from Claude Code.
- Fresh-site rehearsal before submission.
