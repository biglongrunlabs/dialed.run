#!/bin/sh
# Finds the shard reports main's Mutation runs measured under a dependency
# digest, and copies each to <out>/<slug>/stryker-incremental.json:
#
#   sh scripts/main-mutation-reports.sh <digest> <out> <slug>   one shard
#   sh scripts/main-mutation-reports.sh <digest> <out>          every shard
#
# The runs are main's completed runs whose commit is in main's history
# as fetched (scripts/main-mutation-runs.sh), newest first, red or green. A
# run counts only when its commit's own dependencies have <digest>
# (scripts/dependency-digest.ts; a stryker or vitest bump invalidates every
# stored result). Git answers that, so a run that cannot match costs no
# API request. Downloading each report to read its digest cost a PR with no
# match about 2,800, of the 1,000 an hour GitHub allows the repository's
# workflows, and other PRs' checks failed for it (#2592). A report then
# counts when the artifact downloads, the digest recorded beside it is
# <digest>, and it is a regular file that jq reads as a report.
#
# It is not free in a shard, whose checkout has main's commits and none of
# their files: git fetches those from GitHub for each run it checks, 33
# fetches and 33 seconds with 20 runs and no match (measured 2026-12-31).
# Looking once for every shard is #2596.
#
# For one shard, the newest run with a report for it: a PR shard's seed
# (.github/workflows/mutation.yml, "Seed from main's report"). For every
# shard, one download of the newest run that has any: the shard selector's
# coverage (design 259). A run that was cancelled is passed over (#2224), so
# the newest has every shard's report, and a shard it lacks is one the
# selector keeps.
#
# Prints "<slug> <run>" for each report it copies. Exits 1 only when main's
# runs cannot be listed; a report that is not found is simply not printed. A
# download GitHub refused is not the same as a report that is not there: it
# is passed over too, and said on stderr, as is a run whose commit could not
# be read.
#
# DIGEST_FILE names the recorded digest to compare: stryker-deps.txt (the
# default), or stryker-toolchain.txt, the test stack's alone, which a
# Dependabot PR's shards match on (#1888, design 376).
set -eu
case ${DIGEST_FILE:=stryker-deps.txt} in
  stryker-deps.txt) kind=digest ;;
  stryker-toolchain.txt) kind=toolchain ;;
  *)
    echo "DIGEST_FILE must be stryker-deps.txt or stryker-toolchain.txt" >&2
    exit 1
    ;;
esac
digest=$1
out=$2
slug=${3:-}
here=$(dirname "$0")
runs=$(sh "$here/main-mutation-runs.sh" --with-commit refs/remotes/origin/main 20)
mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# Says why run $1 was passed over, unless it only has no such report. A
# storage address can carry a signature after its `?`, so that is cut.
passed_over() {
  grep -qE 'no valid artifacts found|no artifact matches' "$work/said" ||
    echo "::warning::main's run $1 has a report that could not be downloaded: $(sed "s/?[^ \"']*//g;1q" "$work/said")" >&2
}
for listed in $runs; do
  run=${listed%%:*}
  measured=$(node "$here/dependency-digest.ts" "${listed#*:}" 2>/dev/null |
    sed -n "s/^$kind=//p")
  if [ -z "$measured" ]; then
    echo "::warning::main's run $run is passed over: its commit's dependencies could not be read" >&2
    continue
  fi
  [ "$measured" = "$digest" ] || continue
  rm -rf "$work/run"
  if [ -n "$slug" ]; then
    gh run download "$run" --name "stryker-incremental-$slug" \
      --dir "$work/run/stryker-incremental-$slug" 2>"$work/said" ||
      { passed_over "$run"; continue; }
  else
    gh run download "$run" --pattern 'stryker-incremental-*' \
      --dir "$work/run" 2>"$work/said" ||
      { passed_over "$run"; continue; }
  fi
  found=false
  for artifact in "$work/run"/stryker-incremental-*; do
    report="$artifact/stryker-incremental.json"
    name=${artifact##*/stryker-incremental-}
    [ "$(cat "$artifact/$DIGEST_FILE" 2>/dev/null)" = "$digest" ] || continue
    [ -f "$report" ] && [ ! -L "$report" ] || continue
    jq -e '.files | type == "object"' "$report" >/dev/null 2>&1 || continue
    mkdir -p "$out/$name"
    mv "$report" "$out/$name/stryker-incremental.json"
    echo "$name $run"
    found=true
  done
  [ "$found" = true ] && exit 0
done
exit 0
