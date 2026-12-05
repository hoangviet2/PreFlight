# SUBMISSION_CHECKLIST.md — Devpost (submit Mon Dec 21; deadline Tue Dec 22, 12:00 pm PT)

## Required
- [ ] Working Forge app deployed to **production**
- [ ] **Two installation links** for judges (Developer console → app → Distribution): the Jira app on the site and the Bitbucket app on the workspace — tested on a fresh site and workspace
- [ ] Bridge-config step for judges (`docs/SETUP.md` §7: web trigger URL + shared secret as Forge variables)
- [ ] State the limitation: Forge variables are set per app environment by the developer, not per installation, so a judge's own Jira and Bitbucket installs can't point at each other until a settings page exists
- [ ] **Demo video** < 5 min, public on **YouTube**, real product, covers bonus specifics
- [ ] Text description of features and functionality
- [ ] How the project meets the technology requirement (Forge + Jira, Confluence, Bitbucket, Rovo, Teamwork Graph)
- [ ] Detailed setup/config instructions for judges (incl. Bitbucket, custom merge checks, external MCP enablement, optional Slack)
- [ ] Category: **Apps for Software Teams**
- [ ] Bonus prizes selected + one write-up each (below)
- [ ] Everything in English
- [ ] Code repo link (public recommended)
- [ ] Project built/updated on Forge after Oct 27, 2026 ✅ (new project)

## Judging evidence map (20% each)

| Criterion | Evidence to point at |
|---|---|
| Technological implementation | Check engine on real diffs; merge check; two-way MCP; Rovo agent + 7 actions; Forge SQL; TWG read/write; seeder works on empty site; public repo + tests |
| Design | 3 hero screens; one rule card everywhere; first-run flow; empty/loading/error states; native UI Kit, dark mode |
| Potential impact | Real problem (repeat incidents), clear audience, near-miss counter, real user quotes, Marketplace submission |
| Innovation | Lessons → checks automatically; served to AI assistants pre-code; AI assistants propose rules from their own mistakes; push not pull |
| Presentation | 4:30 live video, story with a clear villain and outcome |

## Description outline (Devpost text)
1. **Inspiration** — the double charge story; lessons stay buried; AI assistants lack history.
2. **What it does** — one-liner + 5 bullets (draft, approve, PR check, MCP two-way, near misses).
3. **How we built it** — module list, architecture diagram, data stays in Atlassian.
4. **Challenges** — e.g. Jira ↔ Bitbucket data sharing, Preview APIs, safe regex checks.
5. **Accomplishments** — end-to-end loop for humans and AI; works on an empty site in < 2 min.
6. **What we learned**
7. **What's next** — semantic checks, more lesson sources, Compass integration, Marketplace launch.
8. **How it differs** — vs Rovo search (pull), JSM AI risk assessment (score), Rovo Dev Code Review (general review), Semgrep/Danger (hand-written rules). Fill from RISK_CHECKS step 1.

## Bonus write-ups (one each)

### Best Agents
- `rovo:agent` "Preflight" with 6 actions; drafts rules from postmortems/incidents/Slack threads; cites sources; never auto-approves.
- Reusable actions (`get-rules`, `propose-rule`, `report-near-miss`) other agents can call.
- Available in Rovo chat and (if verified) the Rovo app for Slack.

### Best app with Atlassian MCP
- One `rovo:mcp` module exposing `get_rules`, `report_near_miss`, `propose_rule`.
- Two-way: AI assistants learn rules before coding; report near misses; propose rules from their own reverted changes.
- Shown live from Claude Code (external client) — include enablement steps.
- Optional: publish an open-source `skill.md` telling coding agents to call `get_rules` before editing.

### Best Teamwork Graph integration
- Reads context with `requestTeamworkGraph` (related work, owners).
- Writes approved rules into the graph via `graph:connector` (if step 2 passed) so Rovo Search finds them.
- Slack context comes through Atlassian's Teamwork Graph Slack connector.

### Best Marketplace published app
- Listing link or review ticket link: ______

## Final pre-submit check (Dec 21)
- [ ] Video link opens logged-out
- [ ] Both install links work on a fresh site and workspace
- [ ] README steps tested by someone new
- [ ] Repo public, no secrets
- [ ] Screenshots / GIFs on Devpost page
- [ ] Submitted; confirmation screenshot saved
