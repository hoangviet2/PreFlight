# PreFlight

The repository has no code yet: only `README.md` and the software factory.

## Setup

A fresh checkout needs no setup: there are no dependencies or env files yet.

## Dev server

None yet. When one exists, document here how to start it on a given port.

## Validation

`bash factory/checks.sh`. Today it only checks the branch's diff for
whitespace errors. Add lint, typecheck, test and build commands to it, and
list them here, as the project grows.

## Software factory

`/factory run` builds every open GitHub issue labeled `factory` through
intake → spec → build → gate → review → approve, one PR per issue. State is in
`factory/jobs/` (gitignored); `factory/bin/job` is its only writer. Checks:
`factory/checks.sh`. Dashboard: `cd factory && python3 -m http.server`, then
open http://localhost:8000/dashboard.html.

Each job works in its own git worktree, a full checkout of the repo at
`.worktrees/<job-id>` (gitignored). A tool run from the repo root that doesn't
read `.gitignore` sees those copies too; exclude `.worktrees/` in its config.
