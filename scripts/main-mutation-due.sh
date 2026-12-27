#!/bin/sh
# Whether main's full Mutation run has anything to measure (#2370, design
# 472). `.github/workflows/mutation.yml`'s `scopes` job asks it on main's
# nightly run and on a push that changed a path in that file's
# `on.push.paths`; a run started by hand always measures.
#
#   sh scripts/main-mutation-due.sh schedule|push <dependency digest>
#
# Prints one line: `due: <why>` or `skip: <why>`. It compares HEAD with
# main's newest finished run that left shard reports still downloadable (the
# runs come from scripts/main-mutation-runs.sh). A run that skipped left
# none, so it is never taken for a measurement.
#
#   schedule  skips when that run measured HEAD itself and was green, and
#             its reports outlast the next night. A main that stands still
#             is measured again before its reports expire, or every PR after
#             that would start cold.
#   push      skips when only the lockfile changed since that run, and in
#             neither way a seed is matched by: the dependency digest a PR's
#             shard asks for, and the guardrails fingerprint a local gate
#             does. A linter bump is one; it left every seed good.
#
# Every doubt is `due`: a needless run costs runner hours, a wrong skip
# leaves every PR cold without a word. Needs GH_REPO, GH_TOKEN, a
# full-depth checkout and, for a push, `npm ci`.
set -eu
event=$1
digest=$2

due() {
  echo "due: $1"
  exit 0
}

case $event in
schedule | push) ;;
*) due "a run started by $event always measures" ;;
esac

runs=$(sh "$(dirname "$0")/main-mutation-runs.sh" HEAD 20) ||
  due "main's runs could not be listed"
run=""
for id in $runs; do
  # The first report's name, and whether every one is still there two days
  # from now: past the next night's run.
  reports=$(gh api "repos/$GH_REPO/actions/runs/$id/artifacts?per_page=100" \
    --jq '[.artifacts[] | select((.name | startswith("stryker-incremental-")) and (.expired | not))]
      | select(length > 0)
      | "\(.[0].name) \(all(.[]; (.expires_at | fromdateiso8601) > now + 172800))"') ||
    due "run $id's reports could not be listed"
  [ -z "$reports" ] || {
    run=$id
    break
  }
done
[ -n "$run" ] || due "no finished run in main's history has a report left"
artifact=${reports% *}
lasts=${reports##* }
measured=$(gh api "repos/$GH_REPO/actions/runs/$run" \
  --jq '"\(.head_sha) \(.conclusion)"') || due "run $run could not be read"
commit=${measured% *}
conclusion=${measured##* }

case $event in
schedule)
  [ "$commit" = "$(git rev-parse HEAD)" ] ||
    due "main has moved since run $run measured $commit"
  [ "$conclusion" = success ] || due "run $run on this commit was not green"
  [ "$lasts" = true ] || due "run $run's reports expire within two days"
  echo "skip: main has not moved since run $run measured it green"
  ;;
push)
  # The workflow's own list, so there is no second copy to drift from it.
  paths=$(awk '/^    paths:$/ { on = 1; next }
    on && /^      - / { print $2; next }
    on { exit }' .github/workflows/mutation.yml | tr -d '"')
  [ -n "$paths" ] || due "the workflow's paths could not be read"
  changed=$(git diff --name-only "$commit" HEAD) ||
    due "no diff from $commit, which run $run measured"
  # Whole paths, not globs (a test says the list holds none).
  other=$(printf '%s\n' "$changed" | grep -Fxe "$paths" |
    grep -Fxve package-lock.json | head -n 1) || true
  [ -z "$other" ] || due "$other changed since run $run"
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  gh run download "$run" --name "$artifact" --dir "$work" >/dev/null 2>&1 ||
    due "run $run's report could not be downloaded"
  [ "$(cat "$work/stryker-deps.txt" 2>/dev/null)" = "$digest" ] ||
    due "a dependency the tests can feel changed since run $run"
  here=$(node ./node_modules/guardrails-core/dist/cli.mjs mutation-fingerprint 2>/dev/null) &&
    [ -n "$here" ] || due "this commit's fingerprint could not be written"
  cmp -s "$here" "$work/stryker-incremental.fingerprint.json" ||
    due "what a local gate's seed is matched by changed since run $run"
  echo "skip: this merge changed no dependency the tests can feel since run $run"
  ;;
esac
