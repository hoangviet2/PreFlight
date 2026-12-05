#!/usr/bin/env bash
# The repo's checks. Exit 0 only when the branch is fit to review.
#
# The gate runs this script from the main checkout with the job's worktree as
# the working directory. Keep it fast, deterministic and non-interactive.
set -euo pipefail

# Forge CLI 16 refuses old Node 22.x: use the version pinned in .nvmrc.
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ -s "$NVM_DIR/nvm.sh" ]; then . "$NVM_DIR/nvm.sh"; nvm use --silent >/dev/null; fi

git diff --check origin/main...HEAD
npm ci --prefer-offline --no-audit --no-fund --silent
npm run -s lint
npm test
forge lint --non-interactive --approve MAJOR_VERSION_RULE
(cd bitbucket && forge lint --non-interactive)
