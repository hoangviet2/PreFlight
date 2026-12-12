# SETUP.md — Environment setup for Preflight

Follow top to bottom. Expect ~60–90 minutes the first time. Tick each box.

---

## 0. Accounts you need

- [ ] **Devpost** account, joined Codegeist 2026: https://codegeist2026.devpost.com/ → "Join Hackathon"
- [ ] **Atlassian account** (free): https://id.atlassian.com
- [ ] **Bitbucket Cloud workspace** (free): https://bitbucket.org → create a workspace, e.g. `preflight-demo`
- [ ] **Slack workspace** (optional, only for the Slack part of the demo)
- [ ] **GitHub or Bitbucket repo** for the app's source code (public at submission time is recommended)

---

## 1. Install Node.js

- Forge CLI 16 needs **Node.js ^22.23.4, ^24.22.1 or >=26.12.1** (older 22.x, e.g. 22.20, fails with "Unsupported Node.js version"). The repo pins **Node 26** in `.nvmrc`.
- On Node 26 every `forge` command prints "Forge CLI supports Node.js 22.x or 24.x" — a warning only, commands still work.

```bash
node --version   # must print v26.x
npm --version
```

Recommended: install via `nvm` so you can switch versions:

```bash
nvm install   # reads .nvmrc
nvm use
nvm alias default 26   # so new terminals (and Claude Code's shell) don't fall back to an old 22.x
```

---

## 2. Install and log in to the Forge CLI

```bash
npm install -g @forge/cli
forge --version
```

Create an API token at https://id.atlassian.com/manage/api-tokens, then:

```bash
forge login
# enter your Atlassian email and the API token
forge whoami   # should print your name and account ID
```

Optional, to reduce noise:

```bash
forge settings set usage-analytics false
```

---

## 3. Provision your demo site

Cloud developer sites have **no Rovo**, so Preflight's `rovo:agent` and `rovo:mcp` can't be tested on them. Use a [Forge demo site](https://developer.atlassian.com/platform/forge/provision-a-demo-development-site/) instead: it has **Jira, Confluence, Jira Service Management and Rovo**, lasts **90 days**, and each developer gets **one**.

```bash
forge site provision --non-interactive                 # returns your existing demo site if you already have one
forge deploy
forge install --demo-site --product jira --non-interactive -e development
forge install --demo-site --product confluence -e development --non-interactive  # seeded postmortems need Confluence
```

After scope or module changes, upgrade both installs:

```bash
forge deploy
forge install --demo-site --product jira --upgrade -e development
forge install --demo-site --product confluence --upgrade -e development
```

Note your site URL (e.g. `your-name-dev.atlassian.net`) locally; don't commit it.

The Bitbucket app (`bitbucket/`) installs on the Bitbucket workspace, not the site, so nothing changes there (see §7).

- [ ] Open the site in a browser and confirm Jira, Confluence and **Rovo** work.
- [ ] In Jira, create a software project with key **PAY** (name "Payments"). The seeder expects it. (VERIFY in `docs/DEMO_DATA.md` if you change it.)
- [ ] In Confluence, create a space with key **ENG** ("Engineering").

---

## 4. Connect Bitbucket

- [ ] In your Bitbucket workspace, create a repo **payments-service** and push the sample files from `docs/DEMO_DATA.md` (section "Sample repo").
- [ ] Connect the Bitbucket workspace to your Jira site (Jira → Project settings → Toolchain / Development tools → Bitbucket).
- [ ] Later, when the app is installed in the workspace: **Workspace settings → Custom merge checks → enable** the Preflight check. (The `bitbucket:mergeCheck` module requires a workspace admin to enable custom merge checks before they can be configured.)
- [ ] Then in each repo: **Repository settings → Merge checks → enable "Preflight rules"** for the target branch (e.g. `main`), and tick **Required** where available (Bitbucket Premium). Without Required the check only flags the merge; it does not block it. The Preflight Bitbucket settings page shows these steps too.

---

## 5. Set up Claude Code: Forge skills, MCP servers, TWG and design plugins

Everything in 5a and 5c is **already committed to the repo**. Each collaborator only approves it on first launch, and installs TWG (5b) once.

### 5a. Forge skills and MCP servers (committed)

Installed with the Forge CLI at project scope:

```bash
forge skills install --agent claude   # already done; re-run to update. `forge skills status` to check
```

It wrote:

- `.mcp.json` with two MCP servers, no authentication needed:
  - `forge` — `https://mcp.atlassian.com/v1/forge/mcp`: `forge-development-guide`, `forge-ui-kit-developer-guide`, `list-forge-modules`, `forge-app-manifest-guide`, `search-forge-docs`.
  - `ads-mcp` — `https://mcp.atlassian.com/v1/ads/public/mcp`: Atlassian Design System components, tokens and icons. Use it for every UI ticket.
- `.claude/skills/forge-*`: `forge-app-builder`, `forge-app-review`, `forge-connector`, `forge-cost-optimizer`, `forge-debugger`, `forge-onboarding`, `forge-security-review`.

- [ ] Start `claude` in the repo and **approve** `forge` and `ads-mcp` when asked. `claude mcp list` should show both as connected (not "Pending approval").

**Tell Claude Code to use them** whenever touching `manifest.yml` or Forge APIs (already in `CLAUDE.md`). The Forge MCP server does not run Forge CLI commands or touch files; Claude Code runs the CLI in your terminal.

### 5b. Atlassian agent skills (Teamwork Graph CLI), per user

Gives Claude Code the `twg` skills (`twg`, `twg-jira`, `twg-confluence`, `twg-engineering-work`, `twg-agentic-search`, `twg-code-review`, …). They install per user, so **every collaborator runs this once**. Install Claude Code first.

Run it in a real terminal, not inside Claude Code: it opens a browser OAuth login that needs an interactive terminal. Leave `TWG_AGENT_DEFAULTS` unset.

```bash
curl -fsSL --retry 2 https://teamwork-graph.atlassian.com/cli/install | bash   # installs ~/.local/bin/twg
twg doctor                          # verify auth, site (our dev site) and connectivity
twg skills install --agent claude   # only if doctor says the Claude Code skills are missing
```

- Skills live in `~/.agents/skills/` and are linked into `~/.claude/skills/twg*`.
- An upkeep job (launchd, every 12 minutes) keeps the CLI, auth and skills fresh; `twg doctor` shows its status.
- Log in with the same site as Forge so Jira/Confluence/Bitbucket reads hit the dev site. A Bitbucket token is needed for `twg bb` commands.

Repair later with `twg setup`. Docs: https://developer.atlassian.com/cloud/twg-cli/getting-started/installation/

### 5c. Design plugins (committed)

`.claude/settings.json` enables three plugins for everyone who opens the repo. Every UI or design ticket uses all three:

| Plugin | Skill | Use it for |
|---|---|---|
| `taste-skill@taste-skill` | `taste-skill:design-taste-frontend` | Avoiding generic, templated UI: hierarchy, density, copy |
| `apple-design@apple-design-skill` | `apple-design` | HIG-grade review: clarity, accessibility, dark mode, states |
| `frontend-design@anthropic-plugin-directory` | `frontend-design:frontend-design` | Intentional visual direction for new screens |

They guide decisions **inside** UI Kit and the Atlassian Design System (golden rule 3): the result must still look native to Jira and Bitbucket.

- [ ] On first launch, trust the `taste-skill` and `apple-design-skill` marketplaces when Claude Code asks.

---

## 6. Create the app

The repo already exists (docs, factory, `.claude/`, `.mcp.json`). The app goes in the **repo root**, not a `preflight/` subfolder (ticket #2). Ask Claude Code to use the `forge-app-builder` skill for this.

```bash
cd "$(mktemp -d)"
forge create
# Name: preflight
# Template: pick a Jira UI Kit template (e.g. "jira-issue-panel" with UI Kit)
```

Then:

1. Move the generated files (`manifest.yml`, `package.json`, `src/`, …) into the repo root. Don't overwrite `README.md`, `.gitignore` or anything already in the repo. **Keep the `app.id` that `forge create` generated.**
2. Replace the generated `manifest.yml` modules step by step using `docs/manifest.draft.yml` as the guide. Add modules with the CLI when possible (it scaffolds handlers for you):

```bash
forge module add   # pick product + module, e.g. Rovo → rovo:mcp
```

3. Install dependencies we plan to use:

```bash
npm install @forge/api @forge/react @forge/resolver @forge/sql @forge/events minimatch
npm install @forge/teamwork-graph         # only after RISK_CHECKS step 2 passes
npm install --save-dev vitest eslint
```

4. **Append** to `.gitignore` (never overwrite it: the factory's `/factory/jobs/` and `/.worktrees/` lines must stay), then commit:

```bash
printf "node_modules/\n.env\n*.log\n" >> .gitignore
git add . && git commit -m "Scaffold Preflight Forge app"
```

---

## 7. Deploy and install (development)

Preflight is two Forge apps: the Jira app in the repo root and the Bitbucket app in `bitbucket/`.

1. `cd bitbucket && forge register` (rewrites the placeholder `app.id`)
2. `forge deploy` in the root and in `bitbucket/`
3. `forge install` the root app on the Jira site, and the `bitbucket/` app on the Bitbucket workspace
4. In Jira, open the Preflight rules page as a site admin and copy the URL and secret from **Bitbucket connection**
5. In Bitbucket, open **Workspace settings > Preflight settings**, paste both and save

Dev fallback (used only when nothing is saved in the settings pages):
`forge webtrigger create -f rules-bridge` in the root for the URL; root: `forge variables set --encrypt PREFLIGHT_BRIDGE_SECRET <secret>`; `bitbucket/`: the same secret plus `forge variables set --encrypt PREFLIGHT_BRIDGE_URL <url>`; redeploy both.

After adding scopes or modules later, in the affected app's folder:

```bash
forge deploy && forge install --upgrade
```

Once the Bitbucket app is registered, a maintainer should add `(cd bitbucket && forge lint --non-interactive)` to `factory/checks.sh`.

---

## 8. Day-to-day development loop

```bash
forge tunnel        # runs your functions locally against the dev site; hot reloads
forge logs          # read logs from deployed functions (dev env)
npm test            # unit tests
forge lint          # manifest + code checks
```

Tips:
- `forge tunnel` does not pick up manifest changes. After editing `manifest.yml`: stop the tunnel, `forge deploy`, `forge install --upgrade` if scopes changed, restart the tunnel.
- Secrets (only if needed, e.g. Slack webhook for optional alerts):

```bash
forge variables set --encrypt SLACK_BOT_TOKEN xoxb-...
```

---

## 9. Enable Rovo pieces on your dev site

- [ ] Rovo is active (included in `forge site provision` sites).
- [ ] Open Rovo chat → Agents → find **Preflight** after deploying the `rovo:agent` module.
- [ ] **External MCP** (call Preflight's tools from Claude Code). External exposure is **off by default** and set per site. Steps, in order (same as RISK_CHECKS step 4; the URL is still to be confirmed there):
  1. `forge deploy`
  2. `forge install --demo-site`
  3. Org/site admin: **Atlassian Administration → Apps → Sites → your site → Connected apps → Preflight → turn on the tools**.
  4. Connect Claude Code:
     ```bash
     # appId = the UUID part of app.id in manifest.yml (after ari:cloud:ecosystem::app/)
     claude mcp add --transport http preflight https://mcp.atlassian.com/forge/<appId>
     # Claude Code opens an OAuth consent screen: pick the site, review tools, approve.
     ```
  5. In Claude Code, call the `get_rules` tool.

---

## 10. Optional: Slack

Only if the day-1 Slack check passes (RISK_CHECKS step 5).

- [ ] Atlassian Administration → Connectors → **add the Slack connector** (Teamwork Graph). Needs org admin.
- [ ] Install the **Atlassian Rovo app for Slack** in your Slack workspace and point it at your dev site.
- [ ] In Slack, check that the **Preflight** agent can be chosen.

---

## 11. Production deploy + judge install links (by Dec 19)

Run in the root (Jira app) and again in `bitbucket/` (Bitbucket app):

```bash
forge deploy -e production
forge install -e production    # Jira app on a FRESH test site; Bitbucket app on a fresh workspace
```

Connect the two installs through the settings pages (§7 steps 4-5). The Forge variables are only a dev fallback.

Then create the installation link:
- developer.atlassian.com → **Developer console** → your app → **Distribution** → enable sharing → copy the **installation link**. Do this for both apps.
- Guide: https://developer.atlassian.com/platform/forge/distribute-your-apps/

- [ ] Ask someone who has never seen the app to install it on a fresh site using only the README. Time it. Fix every stumble.

---

## 12. Troubleshooting quick list

| Symptom | Try |
|---|---|
| "Unsupported Node.js version" | `nvm use` in the repo (Node 26 from `.nvmrc`); `nvm alias default 26` |
| `forge` / `ads-mcp` tools missing in Claude Code | Approve them: restart `claude`, or check `claude mcp list` for "Pending approval" |
| `twg` errors or stale skills | `twg doctor`, then `twg setup` |
| `forge deploy` fails on manifest | `forge lint`; ask Claude Code to check with `forge-app-manifest-guide` or use the `forge-debugger` skill |
| Function changes don't show | Is `forge tunnel` running? Did you deploy after a manifest change? |
| 403 on an API call | Missing scope → add to manifest, `forge deploy`, `forge install --upgrade` |
| Agent not visible in Rovo | Deployed + installed on that site? Rovo active? Check `forge logs` |
| Rovo missing (no Agents, no Rovo Studio) | You are on a developer site. Use a demo site: `forge site provision`, then `forge install --demo-site` |
| Merge check never runs | Workspace admin enabled Custom merge checks? Check is enabled for the repo? |
| External MCP client can't connect | Admin enabled tools in Connected apps? Correct appId in URL? |
