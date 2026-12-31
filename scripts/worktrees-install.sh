#!/bin/sh
# Gives a new worktree its node_modules: `npm run worktrees:install`. It
# clones another worktree's install when that is the one `npm ci` would make,
# and runs `npm ci` otherwise (docs/workflow.md §Worktrees; design 526). A
# clone shares its blocks on disk with the source until either is written, so
# it takes about 20 MB and not 1.3 GB, and neither sees the other's writes.
#
# A source has this worktree's lockfile, .npmrc, mise.toml (the Node version)
# and allowScripts (whose install scripts may run), and its install holds
# exactly what the lockfile says. That is read from npm's own list,
# node_modules/.package-lock.json, which npm writes last. `npm ci` removes it
# first, but `npm install` does not, so a file newer than the list also rules
# a source out: an install that stopped partway, or a package edited by hand.
#
# It leaves a node_modules that is already here alone: exit 1. `npm ci`
# replaces one. `cp -c` clones on macOS alone; elsewhere it is `npm ci`.
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
cd "$here"

if [ -e node_modules ] || [ -L node_modules ]; then
  echo "refused: $here has a node_modules already; npm ci replaces it" >&2
  exit 1
fi

installed=node_modules/.package-lock.json

# Whether an install holds every package of this lockfile and no other: an
# optional one may be missing, since npm leaves out other platforms'.
is_whole() {
  jq -en --slurpfile lock package-lock.json --slurpfile have "$1" '
    ($lock[0].packages | del(.[""])) as $lock | $have[0].packages as $have |
    all($have | to_entries[];
      $lock[.key] != null and
      $lock[.key].version == .value.version and
      $lock[.key].integrity == .value.integrity) and
    all($lock | to_entries[]; $have[.key] != null or .value.optional == true)
  ' >/dev/null 2>&1
}

is_source() {
  [ -f "$1/$installed" ] && [ ! -L "$1/node_modules" ] || return 1
  for file in package-lock.json .npmrc mise.toml; do
    cmp -s "$file" "$1/$file" || return 1
  done
  jq -en --slurpfile a package.json --slurpfile b "$1/package.json" \
    '$a[0].allowScripts == $b[0].allowScripts' >/dev/null 2>&1 &&
    is_whole "$1/$installed"
}

# Copied under another name and then renamed, so that a copy cut short is
# never taken for an install.
part=node_modules.part
trap 'rm -rf "$here/$part"' EXIT
trap 'exit 1' HUP INT TERM

clone() {
  rm -rf "$part"
  cp -cRp "$1/node_modules" "$part" || return 1
  # Caches: what tools worked out about the source's own files.
  rm -rf "$part/.cache" "$part/.mf" "$part/.vite" "$part/.vite-temp"
  find "$part" -type f -name .fallow-verified -exec rm -f {} +
  # The source changed while it was read, if its own list is not the copy's.
  # `cp -p` kept each file's date, so a newer one is seen in the copy too.
  cmp -s "$1/$installed" "$part/.package-lock.json" || return 1
  newer=$(find "$part" -type f -newer "$part/.package-lock.json") || return 1
  [ -z "$newer" ] || return 1
  mv "$part" node_modules
}

list=$(git worktree list --porcelain | sed -n 's/^worktree //p')
while IFS= read -r tree; do
  [ "$tree" != "$here" ] || continue
  is_source "$tree" || continue
  if clone "$tree"; then
    # What `npm ci` runs last: this repo's own `prepare`.
    npm run --if-present prepare
    echo "cloned node_modules from $tree"
    exit 0
  fi
  echo "could not clone node_modules from $tree" >&2
done <<EOF_LIST
$list
EOF_LIST

echo "no worktree has this install: running npm ci"
npm ci
