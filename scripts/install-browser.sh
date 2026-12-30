#!/bin/sh
# Installs a Playwright browser and its Ubuntu packages on a CI runner:
#   scripts/install-browser.sh chromium|webkit
#
# In place of `npx playwright install --with-deps`, which can wait on a slow
# Ubuntu mirror until the step's limit (#2528). apt moves to its next mirror
# only when no data arrives at all, so one that crawls holds it for good
# (actions/runner-images#14823). Here the packages are downloaded first,
# under a time limit. When that runs out, the mirror apt tries first is taken
# off the runner's list and the download goes on from the next one.
#
# Only the download is ever cut short, never the install, so there is no
# half-installed package to repair. Signatures are checked as always.
set -eu
browser=${1:?usage: scripts/install-browser.sh chromium|webkit}
mirrors=${APT_MIRRORS:-/etc/apt/apt-mirrors.txt}
# Seconds. The largest set, WebKit's 199 MB, usually takes under 15 and has
# taken 59. The rest of a step's 10 minutes is for the install, under 30.
first_limit=${FIRST_LIMIT:-90}
second_limit=300

settings=$(mktemp)
trap 'rm -f "$settings"' EXIT
echo 'APT::Get::Download-Only "true";' >"$settings"

# Playwright's own `apt-get update` and `apt-get install`, which this apt
# setting stops after the download. As root from the start, so that the time
# limit can stop apt.
download() {
  sudo timeout -k 10 "$1" env APT_CONFIG="$settings" "$(command -v node)" \
    node_modules/.bin/playwright install-deps "$browser"
}

# Which attempt it was, how it ended and how long it took.
attempt() {
  started=$(date +%s)
  result=0
  download "$2" || result=$?
  took=$(($(date +%s) - started))
  case $result in
  0) echo "install-browser: attempt $1 downloaded $browser's packages in $took s" ;;
  124 | 137) echo "install-browser: attempt $1 ran out of time after $took s" ;;
  *) echo "install-browser: attempt $1 failed after $took s, exit $result" ;;
  esac
  return "$result"
}

# The runner's list holds a mirror and its priority on each line; apt tries
# the lowest first. The last one left always stays.
drop_first_mirror() {
  first=$(sed -n 's/^\([^#[:space:]]*\)[[:space:]].*priority:\([0-9]*\).*/\2 \1/p' "$mirrors" 2>/dev/null | sort -n)
  if [ "$(printf '%s\n' "$first" | grep -c .)" -lt 2 ]; then
    echo "install-browser: no other mirror in $mirrors; trying the same one again"
    return
  fi
  first=$(printf '%s\n' "$first" | sed -n '1s/^[0-9]* //p')
  echo "install-browser: leaving out the mirror $first"
  sudo sed -i.bak "\\|^${first}[[:space:]]|d" "$mirrors"
}

if ! attempt 1 "$first_limit"; then
  drop_first_mirror
  attempt 2 "$second_limit" || {
    echo "::error::$browser's Ubuntu packages did not download in two attempts, so no test ran. Slow mirrors run out of time: re-run the job. Any other failure is apt's own, above."
    exit 1
  }
fi
npx --no-install playwright install --with-deps "$browser"
