#!/bin/sh
# Daily update: commit everything on the current branch and push it to your GitHub (origin).
# Usage:  sh scripts/daily-push.sh "what changed today"
set -e
cd "$(dirname "$0")/.."

MSG="${1:-Daily update $(date +%Y-%m-%d)}"
BRANCH="$(git branch --show-current)"

if ! git remote get-url origin >/dev/null 2>&1; then
  echo "No 'origin' remote yet. Add your GitHub repo first:"
  echo "  git remote add origin https://github.com/<username>/<repo>.git"
  exit 1
fi

git add -A
if git diff --cached --quiet; then
  echo "Nothing new to commit on $BRANCH."
else
  git commit -m "$MSG"
fi

git push -u origin "$BRANCH"
echo "Pushed $BRANCH to $(git remote get-url origin)"
