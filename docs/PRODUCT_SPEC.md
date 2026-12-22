# PRODUCT_SPEC.md — Preflight

## 1. One-liner

**Preflight turns every hard lesson into an automatic check — so the same mistake can't ship twice, whether a human or an AI writes the code.**

Key lines for the pitch:
- "Rovo search is **pull**. Preflight is **push** — lessons find you (and your AI assistant) before you make the mistake."
- "AI assistants learn from your team's incidents — and your team learns from AI's mistakes."

Codegeist 2026 theme fit: **Build with context** (lessons become context in the Teamwork Graph) · **Ship with confidence** (every change is checked against what the team has learned).

## 2. Problem

Teams repeat mistakes. After an incident, the lesson is written in a postmortem or buried in a Slack thread, and nobody reads it again. Months later a new developer — or, increasingly, an **AI coding assistant** that knows the code but not the company's history — makes the same mistake.

## 3. Audience

Software teams that are 1+ year old, use **Jira + Confluence + Bitbucket**, write postmortems or do code review, and use AI coding assistants (Rovo Dev, Claude Code, Cursor).

Personas used in the demo:
- **Carlos** — senior engineer, owns `payments/`, approves rules.
- **Maya** — developer who works with an AI coding assistant.
- **Dan** — developer who opens a risky PR.
- **Priya** — engineering manager who asks questions in Slack/Rovo.

## 4. What Preflight is NOT (positioning)

- Not a generic risk score — Jira Service Management already has AI risk assessment for changes.
- Not a general AI code reviewer — Rovo Dev Code Review already reviews PRs against Jira criteria.
- Not hand-written lint rules like Semgrep/Danger — Preflight **writes the rules from your incidents** and **feeds them to AI assistants**.

## 5. Core concepts

**Lesson source** — where a lesson came from: `incident`, `postmortem`, `slack_thread`, `revert`, `reopened_bug`, `ai_proposal`, `manual`.

**Rule** — a short, human-readable statement + why + owner + targets + check.

```yaml
id: PF-7
title: Retries must reuse the idempotency key
why: INC-219 — customers were charged twice when retries sent a new request without the key.
owner: Carlos
status: approved          # draft | approved | rejected | stale
targets:
  - "payments/**/retry*.ts"
sources:
  - { type: incident,     ref: PAY-219, url: ... }
  - { type: postmortem,   ref: "Double charge, Oct 2026", url: ... }
  - { type: slack_thread, ref: "#inc-219", url: ... }
check:
  files: ["payments/**/retry*.ts"]
  must_contain: ["Idempotency-Key"]      # evaluated on the full file at the PR's source commit
  must_not_contain: []                    # evaluated on added lines only
  action: block                           # warn | block
trust: 0.9                                # 0..1, adjusted by outcomes
```

**Check** — deterministic, cheap, explainable: file globs + regex `must_contain` / `must_not_contain`. No LLM at PR time.

**Near miss** — a rule hit that led to a fix before merge, or an AI assistant that changed course after reading a rule.

## 6. Features and user stories

Priority: **P0** = must ship for submission · **P1** = ship if on schedule · **P2** = only if time remains.

### F1. Rule store and rule card (P0)
- As a team member, I see every rule as a **rule card**: title, why, sources (with links), owner, targets, check, status, trust.
- AC: one shared UI Kit component used on every surface; empty/loading/error states.

### F2. Draft rules with the Preflight agent (P0)
- As Carlos, I open Rovo chat → Preflight → "Scan our history for lessons". The agent lists lesson sources (postmortems, incident issues), reads them, and creates **draft rules with checks**.
- As anyone, I ask the agent "Make a rule from PAY-231" and it drafts one.
- AC: drafts are created through the `create_draft_rule` action with all fields; the agent cites its sources; nothing is approved automatically.
- Note: drafting uses the **Rovo agent's own reasoning** (no Forge LLM cost).

### F3. Approve rules (P0)
- As an owner, I approve / edit / reject drafts in one click — on the Jira issue (issue panel) and in **batch** on the library page ("Approve 12 in 2 minutes").
- As an owner (or Jira admin), I **retire** an approved rule in one click on the rules page: it moves to `stale`, stops showing on PRs and in `get-rules`, and its Teamwork Graph document is deleted.
- A rule created on the rules page is owned by its creator by default; the creator can pick another owner on create, and the current owner or a Jira admin can change it later ("Change owner"). A draft approved without an owner gets the approver as its owner.
- AC: approval records who/when; edited checks are validated (regex compiles, glob valid) before saving.

### F4. Check engine on pull requests (P0)
- As Dan, when I open or update a PR in Bitbucket, Preflight evaluates approved rules whose targets match changed files.
- The **PR card** shows: matching rules, pass/fail per rule with the exact reason (`payments/retry.ts is missing "Idempotency-Key"`), sources, owner, checklist, buttons (Add owner as reviewer, Acknowledge, Ask Preflight).
- The **custom merge check** blocks merge when a `block` rule fails, until the owner approves the PR or someone acknowledges with a reason. (Built: owner approval lifts it, matched by Atlassian account id, which Jira and Bitbucket share; acknowledge is a follow-up. If Preflight can't check, the merge passes.)
- AC: evaluation < 5 s for a PR with ≤ 50 changed files; results are explainable; failures logged as events.

### F5. MCP tools for AI coding assistants (P0: get_rules · P1: report_near_miss, propose_rule)
- `get_rules(files)` → rules + checks for those paths, so the assistant writes it right the first time.
- `report_near_miss(rule_id, summary, ref)` → counted as an AI near miss.
- `propose_rule(title, why, paths, source_ref)` → creates a **draft** rule for human approval.
- AC: exposed via one `rovo:mcp` module; same actions are available to the Rovo agent; inputs validated; respects user permissions.

### F6. Near-miss counter (P0, simple)
- A single headline on the library page: "**7 repeat mistakes stopped this month** — 3 from humans, 4 from AI assistants", plus a small list of recent events.
- Near miss rules: PR had a failing rule, then a later commit made it pass before merge → human near miss. `report_near_miss` call → AI near miss.
- Trust: acknowledged-and-merged warnings with no follow-up incident lower trust slightly; rules with trust < 0.3 are flagged **stale** for review. (P1) Built as a daily job; the "no follow-up incident" exception is not built yet.

### F7. Demo-data seeder (P0)
- Admin page button "Load demo data": creates real Jira issues (incident + reopened bug), Confluence postmortem pages, and a few draft rules; shows what was created with links; "Remove demo data" cleans up.
- AC: works on an empty judge site in < 2 minutes; idempotent (running twice doesn't duplicate).

### F8. Teamwork Graph integration (P0 read · P1 write)
- **Read:** enrich rule cards and agent answers with related work items/owners via `requestTeamworkGraph` (as user).
- **Write:** publish approved rules into the Teamwork Graph (via `graph:connector` + `@forge/teamwork-graph`) so Rovo Search/Chat can find them natively. VERIFY feasibility in RISK_CHECKS step 2.

### F9. Slack (P1, optional for judges)
- Ask the Preflight agent in Slack via the **Atlassian Rovo app for Slack**.
- The agent reads incident threads through Atlassian's **Teamwork Graph Slack connector** and can draft a rule from a thread.
- No Slack code in our app for this. VERIFY in RISK_CHECKS step 5.

### F10. Lesson listeners (P1)
- Jira trigger: issue reopened (bug) or incident resolved → create a "lesson source" record and notify owner "Draft a rule?".
- Bitbucket: PR whose title starts with "Revert" merged → lesson source.
- Confluence: page with label `postmortem` created → lesson source.

### Cut list (do not build unless everything else is done)
- Slack alerts via Slack Web API
- Fancy charts/stats beyond the near-miss headline
- Automatic LLM "broken rule" verdicts
- AST/semantic code analysis

## 7. Non-functional requirements

- **Trust:** humans approve every rule; agent never auto-approves. Read user content `asUser`.
- **Data stays in Atlassian:** Forge SQL + Teamwork Graph; no external backend.
- **Performance:** PR card renders < 3 s; merge check < 5 s.
- **Accessibility:** UI Kit components, keyboard reachable, dark mode works.
- **Robustness:** every external call has timeouts, retries where safe, and friendly errors.
- **Judge-proof:** core flow works without Slack, without external MCP, and (with fallback) without TWG write.

## 8. Success metrics (shown in demo)

- Rules created and approved
- Near misses (human vs AI)
- Time from lesson to approved rule
- Quotes from 3–5 real developers who tried it
