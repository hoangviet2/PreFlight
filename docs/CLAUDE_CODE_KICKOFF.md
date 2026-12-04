# CLAUDE_CODE_KICKOFF.md — Prompts to paste into Claude Code

Use these in order. One prompt per session/milestone keeps Claude Code focused.

---

## Prompt 1 — Orientation (first session)

```
Read CLAUDE.md and every file in docs/. Then:
1. Confirm the Forge MCP server ("forge") is connected and list its tools.
2. Summarise the product in 5 bullets and list every item marked VERIFY.
3. Using the forge MCP tools, check each VERIFY item you can confirm from docs
   (module names, fields, trigger/event names, scopes, runtime name).
   Update docs/ARCHITECTURE.md and docs/manifest.draft.yml with what you confirm,
   and leave VERIFY on anything you couldn't confirm.
Do not write app code yet.
```

## Prompt 2 — Risk spike 3 (Jira + Bitbucket)

```
Follow docs/RISK_CHECKS.md step 3. Create a throwaway branch spike/jira-bitbucket.
Build the smallest app that has a jira:globalPage and a bitbucket:repoPullRequestCard,
writes a value from Jira and tries to read it from Bitbucket.
Give me the exact forge commands to run (deploy, install into Jira site, install into
Bitbucket workspace). After I report results, record the decision in RISK_CHECKS.md
and ARCHITECTURE.md section 3.
```

## Prompt 3 — Other spikes

```
Follow docs/RISK_CHECKS.md steps 2, 4 and 6 one at a time, on separate spike branches.
For each: tell me what to run and what to look for, then record result + decision.
```

## Prompt 4 — Core build (M1)

```
Implement milestone M1 from docs/BUILD_PLAN.md (Dec 7–11), in this order:
1. src/db: Forge SQL schema + migrations from ARCHITECTURE.md section 4.
2. src/checks: pure check engine + vitest unit tests (write tests first).
3. Shared UI Kit rule card + library page (create/approve/reject).
4. Bitbucket client (diffstat, diff, file at commit) + PR card + merge check.
5. Near-miss detection + headline.
6. get-rules action + rovo:mcp module.
After each step: run npm test and forge lint, show me the diff summary, and commit.
Respect CLAUDE.md golden rules (no fake data, UI Kit first, empty/loading/error states).
```

## Prompt 5 — Agent + seeder (M2)

```
Implement milestone M2: rovo:agent with src/agent/prompt.txt, actions
list-lesson-sources, read-lesson-source, create-draft-rule, explain-rule, propose-rule,
report-near-miss; batch approval; admin page seeder using docs/DEMO_DATA.md
(idempotent, tagged preflight-demo, with Remove demo data).
Then walk me through the end-to-end manual test script in BUILD_PLAN.md.
```

## Prompt 6 — Polish (M4)

```
Review every screen against docs/PRODUCT_SPEC.md and CLAUDE.md:
consistent rule card, copy in sentence case, empty/loading/error states,
degradation messages from ARCHITECTURE.md section 10, dark mode.
List issues first, then fix them one by one.
```

## Prompt 7 — Submission

```
Using docs/SUBMISSION_CHECKLIST.md, draft the Devpost description and the four bonus
write-ups from what is actually implemented (check the code, don't assume).
Update README.md install steps to match reality. Flag anything unverified.
```
