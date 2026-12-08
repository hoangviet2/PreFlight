# RISK_CHECKS.md — Day 1–2 spikes (Dec 5–6)

Do these **before building features**. Each is a small throwaway spike (1–3 hours). Record the result and decision at the bottom of each section, and update `docs/ARCHITECTURE.md`.

Order matters: steps 1 and 3 can change the whole plan.

---

## Step 1 — Is the idea still novel? (30–45 min, no code)

- [ ] Search the Atlassian Marketplace for: `postmortem`, `lessons learned`, `guardrail`, `incident rules`, `merge check`, `code owners rules`, `AI agent rules`.
- [ ] Search the web for "postmortem to lint rule", "incident learnings enforced in pull requests", "rules for AI coding agents from incidents".
- [ ] Note any similar product and how Preflight differs (write it into `docs/SUBMISSION_CHECKLIST.md` → Innovation paragraph).

**Pass:** nothing does "lessons → checks on PRs → also served to AI assistants via MCP".
**If something similar exists:** sharpen the angle (two-way AI loop, Atlassian-native, Teamwork Graph) — don't panic.

Result: ______  Decision: ______

---

## Step 2 — Teamwork Graph read + write (2–3 h)

Read:
- [ ] In a scratch function: `await api.asUser().requestTeamworkGraph(\`query { echo(myString: "Hello") }\`)` → works? Needs a live site, not run.
- [ ] Query something real (work items related to an issue, or people) → returns data on the dev site? Needs a live site, not run.
- [x] Which scope(s) did the manifest need? From docs, not run on a site: one granular `read:graph:<object>:<product>` scope per object queried (e.g. `read:graph:issue:jira`, `read:graph:page:confluence`, `read:graph:user:atlassian`); calls run as the user. The docs don't name a separate base scope. Confirm with `forge lint` on the live spike.
  - Docs: curated query `jiraWorkItemLinkedExternalPullRequests(id: <issue ARI>)` with `read:graph:issue:jira` + `read:graph:pull-request:external`, used by `getRelatedWork`. Still VERIFY on a live site: the node type name `ExternalPullRequest` and its `title`/`url` fields.

Write:
- [ ] Ask Forge MCP (`search-forge-docs`) / docs: can a `graph:connector` describe our **own app's** data (rules) rather than an external system? Which **object type** fits (`atlassian:document`?) Object type: confirmed in the docs as an example id `atlassian:document` (https://developer.atlassian.com/platform/forge/manifest-reference/modules/teamwork-graph-connector/, from docs, not run on a site); the object type reference calls the same concept `ExternalDocument` (https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/ExternalDocument/), unresolved. Own-app data: docs don't answer; needs the live spike.
- [ ] Spike: declare a connector, push one rule object with `@forge/teamwork-graph`, then search for it in Rovo Search. Needs a live site, not run.
- [ ] Is the Connector SDK usable without joining an EAP? Docs found don't state EAP vs Preview/GA for `graph:connector`. Settled by `forge lint`/`forge deploy` on the spike.

**Pass:** read works; write either works or is clearly not feasible in 2 days.
**Fallback:** keep read only; store rules in Forge SQL; explain clearly in the TWG bonus write-up what's read and why.

Result (from docs, not run on a site): read uses per-object `read:graph:<object>:<product>` scopes, as the user, Preview API (https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/requestTeamworkGraph/). Write: connectors ingest documents (https://developer.atlassian.com/platform/teamwork-graph/connector-reference/overview/); object type `atlassian:document` is the docs' example id (https://developer.atlassian.com/platform/forge/manifest-reference/modules/teamwork-graph-connector/); own-app data and EAP status are not answered by the docs. Decision: read go; write pending live spike, fallback is read only.

Write result on the demo site: approvals showed the "not yet searchable in Rovo" banner because no site admin had connected the "Preflight rules" connector, so `onGraphConnectionChange` never stored a connection id and `publishRule` had nowhere to write (diagnosed from the code, not from `forge logs`). Fix is the admin step (Atlassian Administration → Apps → Connected apps → Preflight → Connections → Connect); the admin page banner now says so.

---

## Step 3 — Jira site + Bitbucket workspace: one app, shared data? (2–3 h) ⚠️ CRITICAL

- [ ] Deploy a scratch app with one `jira:globalPage` and one `bitbucket:repoPullRequestCard`.
- [ ] `forge install` into the Jira site, then into the Bitbucket workspace. Does it work as one app?
- [ ] Write a value to Forge storage from Jira; read it from the Bitbucket card. Same data or separate?
- [ ] Can the Bitbucket function read the PR diff and a file at a commit via `api.asApp().requestBitbucket(...)`?
- [ ] Enable custom merge checks in workspace settings; does a trivial `bitbucket:mergeCheck` run and block?

**Pass A:** shared storage → simplest architecture.
**Pass B:** separate storage → build the **web trigger bridge** (ARCHITECTURE section 3, option B). Spike it: Jira-side `webtrigger` returns JSON; Bitbucket-side fetch with egress permission works.
**Fallback C:** rules exported to `.preflight/rules.yml` in the repo.

Result: one app can't hold both (`Workspace scopes can not be used with site scopes`); split into two apps; Decision B

---

## Step 4 — `rovo:mcp` end to end from Claude Code (1–2 h)

- [x] Add `rovo:mcp` + one `get-rules` action returning a fixed test rule (spike only): `manifest.yml`, `src/actions/getRules.js`.
- [ ] 1. `forge deploy`
- [ ] 2. `forge install` (pick the dev site; Jira). In Rovo Studio, can a custom agent call the tool?
- [ ] 3. As admin: Atlassian Administration → Apps → Sites → site → Connected apps → Preflight → enable tools.
- [ ] 4. `claude mcp add --transport http preflight https://mcp.atlassian.com/forge/<appId>` (appId = UUID after `ari:cloud:ecosystem::app/` in `manifest.yml`) → OAuth consent.
- [ ] 5. In Claude Code, call the `get_rules` tool; expect the fixed spike rule.
- [ ] Note the exact URL that worked (docs and older RFC differ).

**Pass:** Claude Code calls `get_rules` successfully.
**Fallback:** demo MCP via a Rovo Studio agent; document external setup as "admin-enabled preview" in README.

Result: ______  URL that worked: ______

---

## Step 5 — Slack via Rovo (1 h, optional)

- [ ] Connect Slack to Teamwork Graph (Atlassian Administration → Connectors → Slack).
- [ ] Install the Atlassian Rovo app for Slack, point to the dev site.
- [ ] Can a **Forge-built** `rovo:agent` (Preflight) be selected in Slack? Does it answer using our actions?
- [ ] Can the agent read a Slack thread's content via Rovo (ask it to summarize `#inc-219`)?

**Pass:** both work → keep Slack in the demo (video), optional for judges.
**Fallback:** drop Slack from scope; mention as roadmap.

Result: ______  Decision: ______

---

## Step 6 — Rovo agent can draft good rules (1 h)

- [ ] Give the agent the sample postmortem from `docs/DEMO_DATA.md` via `read-lesson-source`.
- [ ] Does it call `create-draft-rule` with a sensible title, glob and regex?
- [ ] Iterate on `src/agent/prompt.txt` until 4 of 5 attempts are good.

**Pass:** drafts are usable with light edits.
**Fallback:** deterministic extraction of the postmortem "Lessons / Action items" section into drafts, agent only polishes.

Result: ______

---

## Summary table (fill in)

| Step | Pass? | Decision | Plan impact |
|---|---|---|---|
| 1 Novelty | | | |
| 2 TWG | Partial (docs only) | Read go; write pending spike | Read scopes `read:graph:<object>:<product>`; write (own data, EAP) needs the live spike, else read only |
| 3 Jira + Bitbucket | No | B | One app can't hold both (`Workspace scopes can not be used with site scopes`); split into two apps; web trigger bridge |
| 4 MCP | | | |
| 5 Slack | | | |
| 6 Agent drafting | | | |
