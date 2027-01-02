#!/bin/sh
# Runs a mutation shard and says how little memory the machine had left:
#
#   scripts/watch-memory.sh npx stryker run --fileLogLevel info …
#
# Some shards lose their runner after an hour, and a lost runner leaves no
# log. A shard that passes can still say how close it came. Its whole first
# run is one process and the mutants are several, so each has its own low
# point. Stryker's log file says when the first ends.
#
# It only watches: the command's exit status is the script's, whatever the
# watching does, and the sampler stops when this script does.
meminfo="${MEMINFO:-/proc/meminfo}"
log="${STRYKER_LOG:-stryker.log}"
# A template, because macOS's plain mktemp ignores TMPDIR.
samples=$(mktemp "${TMPDIR:-/tmp}/tmp.XXXXXX") || exec "$@"

# A line a sample: minute, phase, then KB of memory available, of memory in
# all, and of swap in use.
watch() {
  start=$(date +%s)
  phase=first
  while kill -0 "$1"; do
    if [ "$phase" = first ] && grep -q 'Initial test run succeeded' "$log"; then
      phase=mutants
    fi
    awk -v minute=$((($(date +%s) - start) / 60)) -v phase="$phase" '
      { kb[$1] = $2 }
      END {
        if ("MemAvailable:" in kb)
          print minute, phase, kb["MemAvailable:"], kb["MemTotal:"], kb["SwapTotal:"] - kb["SwapFree:"]
      }' "$meminfo" >>"$samples"
    sleep "${EVERY:-5}"
  done
}
watch $$ </dev/null >/dev/null 2>&1 &
sampler=$!

"$@"
status=$?

{
  kill "$sampler"
  line=$(awk '
    function gb(kb) { return sprintf("%.1f GB", kb / 1048576) }
    !($2 in low) || $3 < low[$2] { low[$2] = $3; at[$2] = $1 }
    NR == 1 || $5 > swap { swap = $5; swapped = $1 }
    { total = $4 }
    END {
      if (!NR) { print "memory: not measured"; exit }
      printf "memory: least available of %s:", gb(total)
      if ("first" in low) printf " %s in the first run (minute %d),", gb(low["first"]), at["first"]
      if ("mutants" in low) printf " %s in the mutants (minute %d),", gb(low["mutants"]), at["mutants"]
      printf " most swap %s (minute %d)\n", gb(swap), swapped
    }' "$samples")
  rm -f "$samples"
} 2>/dev/null
echo "$line"
[ -z "${GITHUB_STEP_SUMMARY:-}" ] || echo "$line" >>"$GITHUB_STEP_SUMMARY"
exit "$status"
