# CLAUDE.md — Preflight (Codegeist 2026)

This file tells Claude Code what we are building and how to work in this repo. Read it first, every session.

## What we're building

**Preflight** is an Atlassian Forge app for the **Codegeist 2026** hackathon (category: **Apps for Software Teams**).

> Preflight turns every hard lesson into an automatic check — so the same mistake can't ship twice, whether a human or an AI writes the code.

- Lessons come from: incidents + Confluence postmortems, Slack incident threads (via Atlassian's Teamwork Graph Slack connector), reverted PRs, reopened bugs, AI assistants (`propose_rule`), and a manual "Make this a rule".
- The **Preflight Rovo agent** turns a lesson into a **rule + a simple check**. A human owner approves it.
- Rules are stored in **Forge SQL** and published to the **Teamwork Graph**.
- Rules show up: on **Bitbucket pull requests** (card + custom merge check), in **AI coding tools** via `rovo:mcp` (two-way), in **Rovo chat** (and the Rovo app for Slack), and as a **near-miss counter**.

Full details: `docs/PRODUCT_SPEC.md` and `docs/ARCHITECTURE.md`.

## Hackathon facts that constrain the code

- Deadline: **Tue Dec 22, 2026, 12:00 pm PT**. We submit **Dec 21**.
- Judges install the app into **their own, empty test site** via an installation link. Everything must work there. Hence the **demo-data seeder** is a core feature, not a nice-to-have.
- Judged 20% each on: Technological implementation (no hardcoded demo, no thin wrapper), Design, Potential impact, Innovation, Presentation.
- Bonus prizes we target: Best Agents (`rovo:agent`, actions), Best Atlassian MCP (`rovo:mcp`), Best Teamwork Graph integration, Best Marketplace published app.
- Forge LLM usage is optional and **not free** (no credits). **Do not call Forge LLM APIs** unless the team explicitly decides to. AI reasoning happens inside the **Rovo agent** (free to us).

## Golden rules for Claude Code

1. **Check Forge docs before writing manifest or platform code.** Use the Forge MCP server (`forge` MCP, see `docs/SETUP.md`): `list-forge-modules`, `forge-app-manifest-guide`, `search-forge-docs`. Module fields change; never guess.
2. **Never fake data in the product.** Demo data is created by the seeder through real APIs. No hardcoded rule lists, PRs or stats in UI code.
3. **UI Kit first** (`@forge/react`) for native Atlassian look. Use Custom UI only if UI Kit truly can't do it.
4. **One rule card component** everywhere (rule, why, sources, owner, check). Same anatomy in Jira, Bitbucket, admin page.
5. **Every screen has empty, loading and error states.**
6. **Least-privilege scopes.** Add a scope only when a feature needs it, and note why in `docs/ARCHITECTURE.md`.
7. **Act as the user** (`asUser`) when reading user-visible content, so permissions are respected. Use `asApp` only for background jobs and merge checks.
8. **Graceful degradation:** the core flow (rule → PR check → MCP) must work even if Rovo, Slack, external MCP or the Teamwork Graph write path are unavailable on a judge's site. Show a helpful message, never a crash.
9. **No secrets in git.** Use `forge variables set --encrypt`. Never commit `.env`, API tokens or tunnel configs.
10. **Small, reviewable commits.** Run `npm run lint`, `npm test` and `forge lint` before committing.
11. Items marked **VERIFY** in docs are unconfirmed. Confirm with the Forge MCP server or a quick spike before building on them, then update the doc.
12. **Smallest change that fully solves the task.** Reuse what's in the repo, then the standard library, then native platform/Forge features, then installed deps; add a dependency only when a few lines can't do it. No speculative abstractions, config or scaffolding "for later". Fewest files, shortest diff. Keep prose short: specs, reports and reviews say what matters and stop. Never cut validation, security, error handling or the required UI states to get there.

## Repo layout (target)

```
manifest.yml              # Jira app manifest (start from docs/manifest.draft.yml)
bitbucket/                # Bitbucket app: manifest.yml plus Bitbucket-only code in bitbucket/src/
src/
  index.js                # function exports (handlers)
  actions/                # Rovo + MCP action handlers (get_rules, report_near_miss, propose_rule, create_draft_rule, ...)
  checks/                 # check engine (glob + must/must-not contain), rule validation (validateRule.js), pure + unit-tested
  db/                     # Forge SQL schema, migrations, queries
  graph/                  # Teamwork Graph read (requestTeamworkGraph) + write (graph:connector / @forge/teamwork-graph)
  triggers/               # Jira / Confluence / Bitbucket event handlers
  seed/                   # demo-data seeder
  frontend/               # UI Kit screens: issue panel, PR card, library page, admin page
  shared/                 # rule card, types, constants
test/                     # unit tests (check engine first)
docs/                     # all planning docs (this pack)
```

## Common commands

```bash
forge lint                       # Jira app (root): validate manifest + code
forge deploy                     # Jira app: deploy to development
forge tunnel                     # live-reload against your dev site
forge logs                       # read function logs
forge install --upgrade          # after adding scopes/modules
forge deploy -e production       # before creating the judge install links
cd bitbucket && forge lint       # Bitbucket app: same forge commands, run in bitbucket/
cd bitbucket && forge deploy
npm test                         # unit tests (check engine, glob matching, SQL queries)
npm run lint                     # eslint
bash factory/checks.sh           # everything the factory gate runs (npm ci, lint, test, forge lint)
```

## Where things are documented

| Need | File |
|---|---|
| Environment setup (Node, Forge CLI, sites, Bitbucket, Claude Code MCP) | `docs/SETUP.md` |
| What the product does, user stories, acceptance criteria | `docs/PRODUCT_SPEC.md` |
| Modules, data model, events, scopes, fallbacks | `docs/ARCHITECTURE.md` |
| Manifest starting point | `docs/manifest.draft.yml` |
| Day-by-day plan with checkboxes | `docs/BUILD_PLAN.md` |
| Day 1-2 spikes that can change the plan | `docs/RISK_CHECKS.md` |
| Seeder content (incidents, postmortems, repo files) | `docs/DEMO_DATA.md` |
| 4:30 video script | `docs/DEMO_SCRIPT.md` |
| Devpost submission + bonus write-ups | `docs/SUBMISSION_CHECKLIST.md` |
| Prompts to drive each milestone in Claude Code | `docs/CLAUDE_CODE_KICKOFF.md` |
| Rovo agent prompt | `src/agent/prompt.txt` |

## Current status

- [ ] Day 1-2 risk checks (`docs/RISK_CHECKS.md`) — **do these before building features**
- [ ] Core flow
- [ ] Agent + MCP
- [ ] Seeder
- [ ] Polish
- [ ] Video + submission

## Software factory

`/factory run` builds every open GitHub issue labeled `factory` through
intake → spec → build → gate → review → approve, one PR per issue. State is in
`factory/jobs/` (gitignored); `factory/bin/job` is its only writer. Checks:
`factory/checks.sh`. Dashboard: `cd factory && python3 -m http.server`, then
open http://localhost:8000/dashboard.html.

Each job works in its own git worktree, a full checkout of the repo at
`.worktrees/<job-id>` (gitignored). A tool run from the repo root that doesn't
read `.gitignore` sees those copies too; exclude `.worktrees/` in its config.
