# Preflight

**Preflight turns every hard lesson into an automatic check — so the same mistake can't ship twice, whether a human or an AI writes the code.**

Built on Atlassian Forge for Codegeist 2026 (Apps for Software Teams).

> Status: in development. This README is the judge-facing draft; every step must be tested on a fresh site before submission.

## What it does

1. **Learns** from incidents, postmortems, Slack threads, reverts and reopened bugs.
2. **Drafts rules with checks** using the Preflight Rovo agent. A human approves every rule.
3. **Checks pull requests** in Bitbucket and flags merges that repeat a known mistake on every plan, blocking them when the check is Required (Bitbucket Premium).
4. **Teaches AI coding assistants** through MCP (`get_rules`), and learns from them (`report_near_miss`, `propose_rule`).
5. **Counts near misses**, so you can see the mistakes it stopped.

## Install (judges)

1. Open the installation link: `TODO: link`
2. Install into your Jira site (and Confluence, if prompted).
3. Install into your Bitbucket workspace. Then: **Workspace settings → Custom merge checks → enable them**; in each repo, **Repository settings → Merge checks → enable "Preflight rules"** for the target branch, and tick **Required** where available (Bitbucket Premium).
4. In Jira: **Apps → Preflight settings and demo data → Load demo data** (about 1 minute).
5. Import the sample repo `payments-service` into your Bitbucket workspace: `TODO: link`
6. Open **Apps → Preflight rules** to see drafts and approve them.

### Optional
- **Call Preflight from Claude Code / Cursor (MCP):** an admin enables the tools in Atlassian Administration → Apps → Sites → your site → Connected apps → Preflight. Then add the MCP server URL `TODO: verified URL` in your client.
- **Slack:** connect Slack to Teamwork Graph and install the Atlassian Rovo app for Slack, then choose the Preflight agent.

## Try it in 3 minutes
1. Rovo → Preflight → "Scan our history for lessons".
2. Approve PF-7 in the library.
3. Open a PR on `feature/simplify-retry` → see PF-7 fail → push the fix → pass.

## Built with
Forge (UI Kit, Forge SQL, triggers, queues) · Rovo agent + actions · `rovo:mcp` · Teamwork Graph API · Bitbucket PR card + custom merge check · Jira · Confluence

## Development
See `docs/SETUP.md`. Planning docs live in `docs/`.

## License
TODO (e.g. MIT)
