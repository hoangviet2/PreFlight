# BUILD_PLAN.md — Dec 5 → Dec 21, 2026

Submission deadline: **Tue Dec 22, 12:00 pm PT**. We submit **Mon Dec 21**. Submissions are locked after the deadline.

Rule of thumb: **a polished small app beats an unfinished big one.** If a day slips, cut from P1/P2 (see `docs/PRODUCT_SPEC.md`), never from polish or the video.

---

## Milestones

| # | Date | Milestone | Definition of done |
|---|---|---|---|
| M0 | Dec 6 | Risks settled | All `docs/RISK_CHECKS.md` steps have a decision; ARCHITECTURE updated |
| M1 | Dec 11 | Core loop works | Rule (manual) → approved → PR fails check → fix → passes → near miss counted; `get_rules` via MCP |
| M2 | Dec 14 | AI + seeder | Agent drafts rules from seeded postmortems; propose/report tools; seeder works on a fresh site |
| M3 | Dec 16 | Real users | 3–5 developers tried it; quotes collected; top confusions fixed |
| M4 | Dec 18 | Polished | 3 hero screens polished; all states; Marketplace submission sent |
| M5 | Dec 20 | Ready to ship | Video uploaded; Devpost draft complete; fresh-site rehearsal passed |
| M6 | Dec 21 | Submitted | Devpost submitted; confirmation screenshot saved |

---

## Day by day

### Dec 5 (Sat) — Setup + risk spikes
- [ ] `docs/SETUP.md` sections 0–8
- [ ] RISK step 1 (novelty), step 3 (Jira + Bitbucket) ⚠️
- [ ] Repo created, CLAUDE.md + docs committed

### Dec 6 (Sun) — Risk spikes
- [ ] RISK step 2 (TWG), step 4 (MCP), step 5 (Slack), step 6 (agent drafting)
- [ ] Update ARCHITECTURE with decisions; adjust this plan
- [ ] **M0**

### Dec 7 (Mon) — Data + rule card
- [ ] Forge SQL schema + migrations (`src/db`)
- [ ] Rule validation (globs, regex safety)
- [ ] Shared **rule card** component (UI Kit)
- [ ] Library page: list rules, create rule manually, approve/reject

### Dec 8 (Tue) — Check engine
- [x] `src/checks` pure engine + unit tests (glob, must_contain on file, must_not_contain on added lines)
- [ ] Bitbucket diff/diffstat/file-at-commit client
- [ ] (If option B) web trigger bridge for rules

### Dec 9 (Wed) — PR card + merge check
- [x] `bitbucket:repoPullRequestCard`: matching rules, pass/fail reasons, sources, checklist
- [ ] `bitbucket:mergeCheck`: block on failed `block` rules; acknowledge path
- [ ] Event logging (shown/hit/pass_after_hit)

### Dec 10 (Thu) — Near misses + issue panel
- [ ] Near-miss detection (hit → later pass before merge)
- [ ] Near-miss headline on library page
- [ ] `jira:issuePanel`: drafts linked to this issue → approve/edit/reject

### Dec 11 (Fri) — MCP get_rules
- [ ] `get-rules` action + `rovo:mcp`
- [ ] Call it from Claude Code (external MCP) and from Rovo
- [ ] **M1** end-to-end run, record a rough screen capture

### Dec 12 (Sat) — Rovo agent
- [x] `rovo:agent` + prompt
- [x] `list-lesson-sources`, `read-lesson-source`, `create-draft-rule`, `explain-rule`
- [ ] Batch approval on library page

### Dec 13 (Sun) — Seeder + two-way MCP
- [ ] Admin page: Load / Remove demo data (Jira issues, Confluence postmortems; idempotent)
- [ ] `report-near-miss`, `propose-rule`
- [ ] Lesson listeners (P1): reopened bug, postmortem label

### Dec 14 (Mon) — TWG + Slack + fresh-site test
- [ ] TWG read on rule cards; TWG write if step 2 passed
- [ ] Slack path if step 5 passed
- [ ] Install on a **fresh site** with seeder; fix everything that breaks
- [ ] **M2**

### Dec 15–16 (Tue–Wed) — Real users
- [ ] 3–5 developers try it (30 min each): watch, don't help
- [ ] Ask: "Would this have stopped a real incident you remember?" — capture quotes (with permission to use)
- [ ] Fix top 5 confusions
- [ ] **M3**

### Dec 17 (Thu) — Polish
- [ ] Hero screens: approve rules, PR card, library — spacing, copy, icons, dark mode
- [ ] Empty / loading / error states everywhere
- [ ] Degradation messages (no Rovo, no Bitbucket, no external MCP)

### Dec 18 (Fri) — Polish + Marketplace
- [ ] README for judges (install + setup steps, tested)
- [ ] `forge deploy -e production`; installation link created
- [ ] Marketplace listing submitted (save review ticket link)
- [ ] **M4**

### Dec 19 (Sat) — Video
- [ ] Record per `docs/DEMO_SCRIPT.md` (segments), edit to ≤ 4:45, captions
- [ ] Upload to YouTube (public)

### Dec 20 (Sun) — Devpost + rehearsal
- [ ] Devpost text, bonus write-ups (`docs/SUBMISSION_CHECKLIST.md`)
- [ ] Fresh-site rehearsal by someone new using only README + install link
- [ ] **M5**

### Dec 21 (Mon) — Submit
- [ ] Final check of every link (video, install link, repo, Marketplace ticket)
- [ ] Submit on Devpost; screenshot confirmation
- [ ] **M6** 🎉

### Dec 22 (Tue) — Buffer only. Deadline 12:00 pm PT.

---

## End-to-end manual test script (run on M1, M2, M5)

1. Fresh site → install app → admin page → Load demo data.
2. Rovo → Preflight → "Scan our history for lessons" → drafts appear.
3. Library → batch approve PF-7 (and others).
4. Claude Code: ask it to add backoff to `payments/retry.ts` → it calls `get_rules` → keeps the key → calls `report_near_miss`.
5. Bitbucket: open PR removing `Idempotency-Key` → PR card shows PF-7 FAIL with line → merge blocked.
6. Push fix → PF-7 PASS → merge allowed → near miss counted.
7. Library: headline shows human + AI near misses.
8. (Optional) Slack: ask Preflight which rules apply to checkout.
9. Admin: Remove demo data → clean.
