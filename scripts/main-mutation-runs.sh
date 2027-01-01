#!/bin/sh
# Prints the ids of Mutation's completed runs of `main`, newest first,
# keeping only a run whose commit is in the history of the ref given:
#
#   sh scripts/main-mutation-runs.sh [--with-commit] <ref> \
#     <how many runs to look at> [<workflow file> [<status>]]
#
# With `--with-commit` each line is `<run id>:<commit>`.
#
# Main's runs are the nightly one, the ones a merge started and the ones
# started by hand (#2370): `schedule`, `push` and `workflow_dispatch`. A
# pull request's is not, and a fork's branch may be called `main` too, so the
# event is checked and not only the branch.
#
# A run that was cancelled, skipped or never started counts as completed
# and measured nothing: a newer push to `main` cancels a waiting run (#2224). Those are passed over, and not counted,
# within the newest 100 runs.
#
# Both seed readers take their runs from here: the local gate's
# (scripts/fetch-mutation-seed.sh, against HEAD) and a PR's shards in CI
# (.github/workflows/mutation.yml, against main as fetched there). The ref
# is passed in full where a tag could share its short name.
#
# The deploy decision (scripts/deploy-needed.sh) asks the same question of
# another workflow, so it names ci.yml and `success`; without them, it is
# Mutation's completed runs.
set -eu
with_commit=false
if [ "$1" = --with-commit ]; then
  with_commit=true
  shift
fi
ref=$1
limit=$2
workflow=${3:-mutation.yml}
status=${4:-completed}
runs=$(gh run list --workflow "$workflow" --branch main \
  --status "$status" --limit 100 --json databaseId,headSha,conclusion,event \
  --jq '[.[] | select(.event | IN("push", "schedule", "workflow_dispatch"))
      | select(.conclusion | IN("cancelled", "skipped", "startup_failure") | not)]
    | .[:'"$limit"'][] | "\(.databaseId):\(.headSha)"')
for run in $runs; do
  if git merge-base --is-ancestor "${run#*:}" "$ref" 2>/dev/null; then
    if [ "$with_commit" = true ]; then echo "$run"; else echo "${run%%:*}"; fi
  fi
done
