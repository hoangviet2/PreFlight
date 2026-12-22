# Preflight

**Preflight turns every hard lesson into an automatic check — so the same mistake can't ship twice, whether a human or an AI writes the code.**

Built on Atlassian Forge for Codegeist 2026 (Apps for Software Teams).

> Status: in development. This README is the judge-facing draft; every step must be tested on a fresh site before submission.

## What it does

1. **Learns** from incidents, postmortems and reopened bugs.
2. **Drafts rules with checks** using the Preflight Rovo agent. A human approves every rule.
3. **Checks pull requests** in Bitbucket and flags merges that repeat a known mistake on every plan, blocking them when the check is Required (Bitbucket Premium).
4. **Teaches AI coding assistants** through MCP (`get_rules`), and learns from them (`report_near_miss`, `propose_rule`).
5. **Counts near misses**, so you can see the mistakes it stopped.

## Install (judges)

1. Install the Jira app on your Jira site (Confluence is optional): **[Install Preflight for Jira](https://developer.atlassian.com/console/install/323ba458-b213-4b11-94b8-2fad9ea8c271?signature=AYABeLTQ37vcUbVWd4TcIkZalooAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2YKVmKwjG%2BFGpQxjcz6mVgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDAzeP9pzST5r7mm%2FRgIBEIA7l1WgmN%2FoOgtV%2BLOYt7aAVippcrcRPO23rYMQddyI3fOLi%2Fv4dQZAaVi0wSVHiytxOzhfcAUDwUMahXYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH1iZg5t7qtk7ILwF3nZCz2AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMa9RduWvOxY%2BKJEifAgEQgDviaZhYicx2TXfI6%2FY%2FObM9a6QqW4NGK6RzOcU704nXwiIIlWRSwIgcA%2F444iMbDBi4L5%2FXfM3wDfuSbAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbZ8zGERrBG8fAELUwd1s0EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy0OsxFSI4IL2qEzjUCARCAOwsqHNO81HLAJU9kCCXoTiIWyLj56PybTj5%2FhP9v77nVg2jHtmpAcUsCHDYlCh%2FygKOVUiwdYtMOu4tiAgAAAAAMAAAQAAAAAAAAAAAAAAAAAGypfdMEdmmzckZhtszzNzr%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJGzpkY1ty62X1TgELAFOxmF9xc%2Fowt4DZ3Sv8gM%2BsWGF75%2Bp43n%2BEzPXcuI%2BIbid%2BANw3KnpzxJpmGG7mVMykbEts%3D&product=jira&product=confluence)**
2. Install the Bitbucket app on your workspace: **[Install Preflight for Bitbucket](https://developer.atlassian.com/console/install/4268fe4e-ab67-421a-816d-2e4cf1e31320?signature=AYABeKq6c5UygTzQR5UReSDAYsEAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2YKVmKwjG%2BFGpQxjcz6mVgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDAzeP9pzST5r7mm%2FRgIBEIA7l1WgmN%2FoOgtV%2BLOYt7aAVippcrcRPO23rYMQddyI3fOLi%2Fv4dQZAaVi0wSVHiytxOzhfcAUDwUMahXYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH1iZg5t7qtk7ILwF3nZCz2AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMa9RduWvOxY%2BKJEifAgEQgDviaZhYicx2TXfI6%2FY%2FObM9a6QqW4NGK6RzOcU704nXwiIIlWRSwIgcA%2F444iMbDBi4L5%2FXfM3wDfuSbAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbZ8zGERrBG8fAELUwd1s0EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy0OsxFSI4IL2qEzjUCARCAOwsqHNO81HLAJU9kCCXoTiIWyLj56PybTj5%2FhP9v77nVg2jHtmpAcUsCHDYlCh%2FygKOVUiwdYtMOu4tiAgAAAAAMAAAQAAAAAAAAAAAAAAAAAEM8funaIWsoenv2DfpeR97%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKt5Qq0ewkLwFnbtVJB0uszvn6Px1h6PvP9T31h3CordNuCf4BSzJCQYAZ%2BMR0SRZESEU4o%2FnFngionY4jEjloZQz8%3D&product=bitbucket)**
3. Connect them. In Jira, open **Apps → Preflight rules → Bitbucket connection** and copy the URL and secret. In Bitbucket, open **Workspace settings → Preflight settings**, paste both and save.
4. Turn on the merge check: **Workspace settings → Custom merge checks → enable them**; in each repo, **Repository settings → Merge checks → enable "Preflight rules"** for the target branch, and tick **Required** where available (Bitbucket Premium).
5. In Jira: **Apps → Preflight demo data → Load demo data** (about 1 minute).
6. Import the [sample repo](https://bitbucket.org/preflightt/preflightdemo) into your Bitbucket workspace: **Create → Repository → Import repository**, with the URL `https://bitbucket.org/preflightt/preflightdemo.git`. Then turn on its merge check (step 4).
7. Open **Apps → Preflight rules** to see drafts and approve them.

### Optional
- **Call Preflight from Claude Code / Cursor (MCP):** an admin enables the tools in Atlassian Administration → Apps → Sites → your site → Connected apps → Preflight. Then add the MCP server URL `TODO: verified URL` in your client.

## Try it in 3 minutes
1. Rovo → Preflight → "Scan our history for lessons".
2. Approve PF-7 in the library.
3. Open a PR on `feature/simplify-retry` → see PF-7 fail → push the fix → pass.

## Built with
Forge (UI Kit, Forge SQL, triggers, queues) · Rovo agent + actions · `rovo:mcp` · Teamwork Graph API · Bitbucket PR card + custom merge check · Jira · Confluence

## Development
See `docs/SETUP.md`. Planning docs live in `docs/`.

## Privacy
See [PRIVACY.md](PRIVACY.md).

## License
TODO (e.g. MIT)
