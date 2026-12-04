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

- Forge needs **Node.js 20+**. The Forge MCP proxy needs **Node.js 22+**, so **install Node 22 LTS**.

```bash
node --version   # must print v22.x (or at least v20.x)
npm --version
```

Recommended: install via `nvm` so you can switch versions:

```bash
nvm install 22
nvm use 22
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
```

Optional, to reduce noise:

```bash
forge settings set usage-analytics false
```

---

## 3. Create your developer site

Atlassian's Codegeist resources recommend:

```bash
forge site provision
```

This creates a dev site with **Jira, Confluence, Jira Service Management, Rovo (Enterprise), Studio and demo data**. It lasts **90 days** and you can have **one active site**. Note the site URL, e.g. `your-name-dev.atlassian.net`.

- [ ] Open the site in a browser and confirm Jira, Confluence and **Rovo** work.
- [ ] In Jira, create a software project with key **PAY** (name "Payments"). The seeder expects it. (VERIFY in `docs/DEMO_DATA.md` if you change it.)
- [ ] In Confluence, create a space with key **ENG** ("Engineering").

---

## 4. Connect Bitbucket

- [ ] In your Bitbucket workspace, create a repo **payments-service** and push the sample files from `docs/DEMO_DATA.md` (section "Sample repo").
- [ ] Connect the Bitbucket workspace to your Jira site (Jira → Project settings → Toolchain / Development tools → Bitbucket).
- [ ] Later, when the app is installed in the workspace: **Workspace settings → Custom merge checks → enable** the Preflight check. (The `bitbucket:mergeCheck` module requires a workspace admin to enable custom merge checks before they can be configured.)

---

## 5. Set up Claude Code with the Forge MCP server

The Forge MCP server gives Claude Code up-to-date Forge docs, module lists and manifest guidance. It needs **no authentication**.

```bash
claude mcp add --transport http forge https://mcp.atlassian.com/v1/forge/mcp
claude mcp list   # should show "forge"
```

Tools it provides include: `forge-development-guide`, `forge-ui-kit-developer-guide`, `forge-modules-list`, `forge-app-manifest-guide`, `search-forge-docs`.

**Tell Claude Code to use it** whenever touching `manifest.yml` or Forge APIs (already in `CLAUDE.md`).

Note: the Forge MCP server does not run Forge CLI commands or touch files; Claude Code runs the CLI in your terminal.

---

## 6. Create the app

From the folder that will become the repo:

```bash
forge create
# Name: preflight
# Template: pick a Jira UI Kit template (e.g. "jira-issue-panel" with UI Kit)
cd preflight
```

Then:

1. Copy this doc pack in: `CLAUDE.md` at the root, everything else in `docs/`.
2. Replace the generated `manifest.yml` modules step by step using `docs/manifest.draft.yml` as the guide. **Keep the `app.id` that `forge create` generated.**
3. Add modules with the CLI when possible (it scaffolds handlers for you):

```bash
forge module add   # pick product + module, e.g. Rovo → rovo:mcp
```

4. Install dependencies we plan to use:

```bash
npm install @forge/api @forge/react @forge/resolver @forge/sql @forge/events minimatch
npm install @forge/teamwork-graph         # only after RISK_CHECKS step 2 passes
npm install --save-dev vitest eslint
```

5. Initialise git and make the first commit:

```bash
git init
printf "node_modules/\n.env\n*.log\n" > .gitignore
git add . && git commit -m "Scaffold Preflight Forge app"
```

---

## 7. Deploy and install (development)

```bash
forge lint
forge deploy                                  # development environment
forge install                                 # choose product: Jira, then your site
forge install                                 # again: product Confluence, same site (if Confluence modules are used)
forge install                                 # again: product Bitbucket, choose your workspace
```

If `forge site provision` was used, you can also try:

```bash
forge install --demo-site
```

After adding scopes or modules later:

```bash
forge deploy && forge install --upgrade
```

**VERIFY (RISK_CHECKS step 3):** that one app can be installed into a Jira site *and* a Bitbucket workspace and share data. If not, see the fallback in `docs/ARCHITECTURE.md`.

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
- [ ] **External MCP** (to call Preflight's tools from Claude Code): an org/site admin must enable it in **Atlassian Administration → Apps → Sites → your site → Connected apps → Preflight → turn on the tools**. External exposure is **off by default** and set per site.
- [ ] Connect Claude Code to Preflight's MCP tools (VERIFY exact URL in RISK_CHECKS step 4):

```bash
# appId = the UUID part of app.id in manifest.yml (after ari:cloud:ecosystem::app/)
claude mcp add --transport http preflight https://mcp.atlassian.com/forge/<appId>
# Claude Code opens an OAuth consent screen: pick the site, review tools, approve.
```

---

## 10. Optional: Slack

Only if the day-1 Slack check passes (RISK_CHECKS step 5).

- [ ] Atlassian Administration → Connectors → **add the Slack connector** (Teamwork Graph). Needs org admin.
- [ ] Install the **Atlassian Rovo app for Slack** in your Slack workspace and point it at your dev site.
- [ ] In Slack, check that the **Preflight** agent can be chosen.

---

## 11. Production deploy + judge install link (by Dec 19)

```bash
forge deploy -e production
forge install -e production    # onto a FRESH test site to rehearse the judge experience
```

Then create the installation link:
- developer.atlassian.com → **Developer console** → your app → **Distribution** → enable sharing → copy the **installation link**.
- Guide: https://developer.atlassian.com/platform/forge/distribute-your-apps/

- [ ] Ask someone who has never seen the app to install it on a fresh site using only the README. Time it. Fix every stumble.

---

## 12. Troubleshooting quick list

| Symptom | Try |
|---|---|
| `forge deploy` fails on manifest | `forge lint`; ask Claude Code to check with `forge-app-manifest-guide` |
| Function changes don't show | Is `forge tunnel` running? Did you deploy after a manifest change? |
| 403 on an API call | Missing scope → add to manifest, `forge deploy`, `forge install --upgrade` |
| Agent not visible in Rovo | Deployed + installed on that site? Rovo active? Check `forge logs` |
| Merge check never runs | Workspace admin enabled Custom merge checks? Check is enabled for the repo? |
| External MCP client can't connect | Admin enabled tools in Connected apps? Correct appId in URL? |
