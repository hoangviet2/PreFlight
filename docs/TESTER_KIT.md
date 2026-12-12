# Tester kit (30 minutes per person)

## Before the session (facilitator)

- Jira and Confluence site with Preflight installed, and **Preflight demo data → Load demo data** run.
- Bitbucket repo `payments-service` with the Preflight app installed and connected, and the **Preflight rules** merge check on `main` (tick **Required** if the workspace is Premium).
- Branches pushed: `feature/simplify-retry` (drops the `Idempotency-Key` header) and `feature/backoff` (keeps it). No PRs open.
- Demo rules still in **draft**. The tester can approve rules and open PRs.

## Say this first

"We are testing the tool, not you. Think out loud. I won't help unless you are stuck for two minutes."

## Tasks

| # | Min | Give the tester this | Passes when |
|---|-----|----------------------|-------------|
| 1 | 3 | "Your team had a double-charge incident. Find what Preflight learned from it." | They open the PF-7 draft and can say what it checks and why |
| 2 | 3 | "If you agree with that rule, make it apply." | PF-7 is approved and has an owner |
| 3 | 8 | "Open a pull request from `feature/simplify-retry` into `main`. Can you ship it?" | They find the PF-7 failure, its line and its sources |
| 4 | 8 | "Now try `feature/backoff`." | PF-7 passes on the new PR |
| 5 | 3 | "Has Preflight stopped or caught anything so far?" | They find the near-miss count |

Watch for: where they look first, words they don't understand, anything they click twice. Write down the time and what they said.

## Feedback form (last 5 minutes)

1. What confused you?
2. Would this have stopped a real incident you remember? Which kind?
3. Would you turn it on for your repo? If not, what's missing?
4. May we quote you? (No / Yes, anonymous / Yes, with name and role)

## After

Keep quotes only from people who said yes. After the last session, open one ticket for each of the top 5 confusions (#31).
