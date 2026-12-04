# DEMO_SCRIPT.md — 4:30 video (hard limit: under 5:00)

Requirements: public **YouTube**, under 5 minutes, shows the app **running in the real product**, covers bonus-prize specifics, no copyrighted music or third-party trademarks without permission.

Recording tips: 1080p, browser zoom 110–125%, hide bookmarks and notifications, clear mic, captions on, record in segments and cut. Show **live** product — no slides except title and the "how it's built" card.

---

| Time | Scene | On screen | Voice-over (draft) |
|---|---|---|---|
| 0:00–0:20 | Hook | Slack #inc-219 thread, then the postmortem page | "In October, Acme Pay charged 1,284 customers twice. Three weeks later, the same mistake almost shipped again. The lesson was written down. Nobody — and no AI assistant — saw it in time." |
| 0:20–0:40 | Problem + audience | Title card: Preflight logo + one-liner | "Software teams repeat mistakes because lessons stay buried. And AI coding assistants know your code, not your history. Preflight turns every hard lesson into an automatic check." |
| 0:40–1:30 | Install → lessons → rules | Admin page "Load demo data" (fast cut) → Rovo → Preflight agent: "Scan our history for lessons" → agent reads postmortems and Slack thread, drafts rules with checks → library page → batch approve PF-7, PF-3, PF-11 | "Preflight's Rovo agent reads your postmortems, incidents and Slack threads, and drafts rules — each with a simple check. A human always approves. Twelve rules in two minutes." |
| 1:30–2:15 | AI assistant learns | Claude Code terminal: "add exponential backoff to payments/retry.ts" → tool call `get_rules` → response shows PF-7 → code keeps the header, adds a test → `report_near_miss` | "Before writing code, Maya's AI assistant asks Preflight through MCP. It learns about the double charge — and writes it right the first time. It even reports the near miss." |
| 2:15–3:00 | Human PR caught | Bitbucket PR #315 by Dan → Preflight card: PF-7 FAIL, line 42, sources, owner → merge blocked → push fix → PASS → merge | "Dan didn't use an assistant. Preflight catches it on the pull request, shows exactly why, links the incident, and blocks the merge until it's fixed." |
| 3:00–3:30 | The loop + Slack | Slack: "@Rovo ask Preflight what rules apply to checkout?" → answer. Then reply in #inc-231: "make this a rule" → PF-12 draft appears in library | "Anyone can ask Preflight in Slack. And every new incident becomes a new rule. Lessons keep compounding." |
| 3:30–4:00 | How it's built + bonuses | One clean card: architecture diagram with module names | "Built entirely on Forge: a Rovo agent and actions, a rovo:mcp server with two-way tools, Teamwork Graph for context, Forge SQL, a Bitbucket merge check and PR card. Data stays in Atlassian." |
| 4:00–4:30 | Impact + close | Library headline: "7 repeat mistakes stopped this month — 3 humans, 4 AI assistants" → 2 real user quotes on screen → logo | "Rovo search is pull. Preflight is push. Lessons find you — and your AI assistant — before you make the mistake. Preflight: the same mistake never ships twice." |

---

## Shot checklist
- [ ] Clean demo data loaded on a fresh site
- [ ] Claude Code connected to Preflight MCP (OAuth done before recording)
- [ ] Bitbucket branches ready (`feature/simplify-retry`, `feature/backoff`)
- [ ] Slack channels + Rovo app ready (or cut the Slack scene)
- [ ] Real user quotes approved for use
- [ ] Final cut ≤ 4:45, captions, no copyrighted music

## If something isn't working on recording day
- Cut Slack (3:00–3:30) → extend PR scene.
- External MCP not working → show the same `get_rules` call from a Rovo Studio agent.
- Never fake a screen. Judges score "shows the project working end to end".
