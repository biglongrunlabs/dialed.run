#!/bin/sh
# `npm run e2e:ci` (#877): CI's e2e job, both legs, on this worktree's
# head, under one hold of the machine-wide gate lock. One line per step,
# then one verdict.
#
# What it runs is read out of `.github/workflows/ci.yml` by
# scripts/e2e-ci-plan.ts, so a step CI adds runs here as well. The only
# differences from CI: the machine setup steps are skipped (checkout,
# setup-node, `npm ci`, the Playwright install), and the app runs on a free
# port, with CI's `localhost:3000` in `.dev.vars` moved to it, and logs why
# it restarts, if it does (`NODE_DEBUG`, below). Each leg
# starts from a fresh local D1, as each CI job does. This worktree's own
# `.wrangler/state` and `.dev.vars` are set aside and put back afterwards.
# Recorded demo videos in test-results/ are copied out first, because any
# Playwright run deletes that folder.
#
# `npm run e2e:ci -- --update-snapshots` is the same run, re-recording each
# transcript that changed on both legs (#1563). A green one has passed CI's
# e2e with the transcripts it leaves to commit. The legs share one set of
# files, so it is red when the second leg re-records what the first wrote.
#
# POSIX sh because a TypeScript file under this repo's eslint config may not
# spawn a command (as scripts/diagram-audit.sh).

set -eu

root=$(git rev-parse --show-toplevel)
cd "$root"
lock="$HOME/.guardrails-gate.lock"
transcripts=e2e/transcripts

update=""
for option; do
  case "$option" in
  --update-snapshots) update=$option ;;
  *)
    echo "e2e:ci: refused: unknown option $option. The only one is --update-snapshots." >&2
    exit 2
    ;;
  esac
done

if [ "${E2E_CI_LOCK_HELD:-}" != 1 ]; then
  if ! git diff --quiet HEAD --; then
    echo "e2e:ci: refused: this worktree has uncommitted changes. Commit first, because e2e:ci checks the head you are about to push." >&2
    exit 2
  fi
  for kept in .wrangler/e2e-ci-keep-*; do
    if [ -e "$kept" ]; then
      echo "e2e:ci: refused: $kept holds the local D1 and .dev.vars an interrupted e2e:ci set aside. Move them back (or delete it), then run again." >&2
      exit 2
    fi
  done
  export E2E_CI_LOCK_HELD=1
  E2E_CI_QUEUED_AT=$(date +%s)
  export E2E_CI_QUEUED_AT
  echo "e2e:ci: waiting for the gate lock ($lock)"
  # guardrails lock (0.18.0), not a raw lockf: a gate queued behind it names
  # this run instead of "another checkout holds it", and the run is logged.
  # It exits 75 if the wait runs out. Inside an outer `guardrails lock` it
  # runs at once.
  exec node ./node_modules/guardrails-core/dist/cli.mjs lock -- sh "$0" "$@"
fi

head=$(git rev-parse --short HEAD)
work="${TMPDIR:-/tmp}/e2e-ci-$head-$$"
keep="$root/.wrangler/e2e-ci-keep-$$"
mkdir -p "$work/plan" "$work/logs" "$keep"
waited=$(($(date +%s) - ${E2E_CI_QUEUED_AT:-$(date +%s)}))
echo "e2e:ci: lock held after $((waited / 60))m; checking $head (logs in $work/logs)"

npx --no-install tsx scripts/e2e-ci-plan.ts ${update:+"$update"} "$work/plan"
port=$(cat "$work/plan/port")
echo "e2e:ci: app on port $port"

if [ -d test-results ] && [ -n "$(find test-results -name '*.mp4' | head -n 1)" ]; then
  mkdir -p "$work/videos"
  find test-results -name '*.mp4' -exec cp {} "$work/videos/" \;
  echo "e2e:ci: copied the demo videos in test-results/ to $work/videos"
fi

# The lane's own local state, and where it is kept meanwhile.
set_aside() {
  if [ -e "$1" ]; then mv "$1" "$keep/$2"; fi
}
# `-L` as well: a relative link, as a lane's .dev.vars is, dangles in the
# keep folder, and `-e` is false for a link that dangles.
put_back() {
  rm -rf "$1"
  if [ -e "$keep/$2" ] || [ -L "$keep/$2" ]; then mv "$keep/$2" "$1"; fi
}
fresh() {
  rm -rf .wrangler/state .dev.vars
}
restore() {
  put_back .wrangler/state state
  put_back .dev.vars dev.vars
  rmdir "$keep" 2>/dev/null || echo "e2e:ci: $keep still holds files; check it before deleting it." >&2
}
set_aside .wrangler/state state
set_aside .dev.vars dev.vars
trap restore EXIT
trap 'exit 130' INT TERM

verdict() {
  printf 'e2e:ci  %-8s %-8s %7s  %s\n' "$1" "$2" "$3" "$4"
}
elapsed() {
  seconds=$(($(date +%s) - $1))
  printf '%dm%02ds' $((seconds / 60)) $((seconds % 60))
}

# The Cloudflare plugin restarts the dev server without a word; with this it
# names the file it restarted for (#2567).
export NODE_DEBUG=@cloudflare:vite-plugin

red=""
legs=""
recorded=""
for leg in $(cat "$work/plan/legs"); do
  legs="${legs:+$legs and }$leg"
  fresh
  failed=""
  for step in "$work/plan/$leg"/*; do
    case "$step" in
    *.skip)
      verdict "$leg" skip "" "$(cut -f1 "$step") ($(cut -f2 "$step"))"
      ;;
    *.sh)
      label=$(sed -n '1s/^# //p' "$step")
      if [ -n "$failed" ]; then
        verdict "$leg" "not run" "" "$label"
        continue
      fi
      log="$work/logs/$leg-$(basename "$step" .sh).log"
      started=$(date +%s)
      if bash --noprofile --norc -e "$step" >"$log" 2>&1; then
        verdict "$leg" ok "$(elapsed "$started")" "$label"
      else
        verdict "$leg" FAILED "$(elapsed "$started")" "$label"
        tail -n 30 "$log" | sed 's/^/    /'
        echo "    (full log: $log)"
        failed=$label
        red="${red:+$red; }$leg: $label"
      fi
      ;;
    esac
  done
  # The accessibility figure, which only the dev leg measures
  # (e2e/support/a11y-coverage.ts).
  grep -h '^a11y coverage:' "$work/logs/$leg-"*.log 2>/dev/null | sed "s/^/e2e:ci  $leg  /" || true

  if [ -n "$update" ] && [ -z "$failed" ]; then
    mkdir "$work/$leg-transcripts"
    cp -R "$transcripts/." "$work/$leg-transcripts"
    # A file only one leg writes is no disagreement.
    if [ -n "$recorded" ]; then
      differing=$(diff -rq "$work/$recorded-transcripts" "$work/$leg-transcripts" | grep -v '^Only in ' || true)
      if [ -n "$differing" ]; then
        verdict "$leg" FAILED "" "transcripts say what $recorded's did"
        printf '%s\n' "$differing" | sed 's/^/    /'
        red="${red:+$red; }$leg: its transcripts differ from $recorded's"
      fi
    fi
    recorded=$leg
  fi
done

if [ -n "$update" ]; then
  changed=$(git status --porcelain --untracked-files=all -- "$transcripts")
  if [ -n "$changed" ]; then
    echo "e2e:ci: transcripts re-recorded; review the diff, then commit them:"
    printf '%s\n' "$changed" | sed 's/^/    /'
  else
    echo "e2e:ci: no transcript changed"
  fi
fi

if [ -z "$red" ]; then
  echo "e2e:ci: green: $head passed CI's e2e on $legs"
  exit 0
fi
echo "e2e:ci: red: $head failed $red"
exit 1
