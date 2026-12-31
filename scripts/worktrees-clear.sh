#!/bin/sh
# Lists what a worktree can rebuild (Swift and web build output) with its
# size; with --yes, removes it:
#   npm run worktrees:clear [-- --yes] [--node-modules] [--results] [<worktree>]
# The worktree is this one, unless one is named. --node-modules takes the npm
# install too. What a run left behind (demo videos, test and mutation
# reports, transcripts) no build makes again: it is listed as kept, and goes
# only with --results. Run it as a command of its own, since a job started in
# the same shell command is not seen as running. Run it when a lane parks (docs/workflow.md §Worktrees; design
# 525): an iOS worktree that has been through a gate holds 6 to 9 GB of it.
#
# It works from a list, and takes a path only when git ignores it and tracks
# nothing in it. `git clean -X` would also take the local settings, the local
# databases and the gate's records, and leaves the git checkouts that Swift
# keeps in each .build. Kept beside those: ios/UITests/Scratch, and
# ios/.derived/lane.env, the only record of the lane's simulator.
#
# Exit 0, 1 when it refuses or a path would not go, 2 on a usage error.
set -eu

usage() {
  echo "usage: npm run worktrees:clear [-- --yes] [--node-modules] [--results] [<worktree>]" >&2
  exit 2
}

apply=false
npm_too=false
results_too=false
named=
for word; do
  case "$word" in
  --yes) apply=true ;;
  --node-modules) npm_too=true ;;
  --results) results_too=true ;;
  -* | "") usage ;;
  *) [ -z "$named" ] || usage; named=$word ;;
  esac
done

refuse() {
  echo "refused: $1" >&2
  exit 1
}

here=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
tree=$(CDPATH='' cd -- "${named:-$here}" 2>/dev/null && pwd -P) ||
  refuse "$named is not a folder"
# The first worktree git lists is the primary checkout.
trees=$(git -C "$here" worktree list --porcelain | sed -n 's/^worktree //p')
echo "$trees" | grep -qxF "$tree" || refuse "$tree is not a worktree of this repo"
[ "$tree" != "$(echo "$trees" | head -n 1)" ] ||
  refuse "$tree is the primary checkout, not a lane's worktree"

# Every process of this user whose working folder is in the worktree, or
# whose command line names it, as "<pid> <command>". Left out: this script,
# what started it (a shell, npm, an agent's session), and what it is piped
# to, which shares its process group. It fails when either list lacks this
# script, since such a list may lack others too.
running() {
  # lsof fails when it cannot read one process, having listed the others.
  lsof -w -a -d cwd -u "$(id -u)" -Fpn >"$found/folders" 2>/dev/null || true
  ps -ww -ax -o pid=,ppid=,pgid=,args= >"$found/processes" || return 1
  # The path goes through the environment: awk -v reads a backslash as an
  # escape. A command line can hold line breaks, so a line that starts with
  # no numbers belongs to the process before it.
  TREE=$tree awk -v self=$$ '
    function inside(path) { return path == tree || index(path, tree "/") == 1 }
    function names(line, at, after) {
      while ((at = index(line, tree)) > 0) {
        after = substr(line, at + length(tree), 1)
        if (after !~ /[A-Za-z0-9._-]/) return 1
        line = substr(line, at + length(tree))
      }
      return 0
    }
    BEGIN { tree = ENVIRON["TREE"] }
    FILENAME ~ /folders$/ {
      if (/^p/) pid = substr($0, 2)
      if (/^n/) folder[pid] = substr($0, 2)
      next
    }
    /^ *[0-9]+ +[0-9]+ +[0-9]+ / {
      pid = $1; parent[pid] = $2; group[pid] = $3
      sub(/^ *[0-9]+ +[0-9]+ +[0-9]+ +/, "")
      args[pid] = $0
      next
    }
    { args[pid] = args[pid] " " $0 }
    END {
      if (!(self in folder) || !(self in args)) exit 1
      for (pid = self; pid in parent; pid = parent[pid]) mine[pid] = 1
      for (pid in args)
        if (!(pid in mine) && group[pid] != group[self] &&
            (inside(folder[pid]) || names(args[pid])))
          print pid, substr(args[pid], 1, 100)
    }' "$found/folders" "$found/processes"
}

found=$(mktemp -d)
trap 'rm -rf "$found"' EXIT
busy=$(running) || refuse "could not list the processes that run in $tree"
if [ -n "$busy" ]; then
  echo "$busy" >&2
  refuse "the processes above run in $tree; stop them first"
fi

cd "$tree"

# What a build or an install makes again, one path per line, there or not.
rebuildable() {
  if [ -d ios ]; then
    find ios \( -path ios/UITests/Scratch -o -path ios/.derived \) -prune -o \
      -type d \( -name .build -o -name DerivedData \) -prune -print
  fi
  if [ -d ios/.derived ]; then
    find ios/.derived -mindepth 1 -maxdepth 1 \( -name dd -o -name 'dd-*' \
      -o -name built -o -name generator -o -name generator-kept \)
  fi
  printf '%s\n' dist .stryker-tmp
  if [ "$npm_too" = true ]; then echo node_modules; fi
}

# What a run left. Anything else in ios/.derived counts, known or not.
results() {
  if [ -d ios/.derived ]; then
    find ios/.derived -mindepth 1 -maxdepth 1 ! -name lane.env \
      ! -name dd ! -name 'dd-*' ! -name built ! -name generator ! -name generator-kept
  fi
  printf '%s\n' reports/mutation test-results playwright-report \
    .vitest-attachments
}

may_go() {
  [ -e "$1" ] && [ ! -L "$1" ] &&
    git check-ignore -q -- "$1" &&
    [ -z "$(git ls-files -- "$1")" ]
}

in_mb() { echo "$((($1 + 1023) / 1024)) MB"; }

if [ "$apply" = true ]; then verb=removed; else verb=remove; fi
total=0
failed=0
list=$(rebuildable)
if [ "$results_too" = true ]; then
  list="$list
$(results)"
fi
while IFS= read -r path; do
  may_go "$path" || continue
  size=$(du -sk -- "$path" | cut -f 1)
  if [ "$apply" = true ] && ! rm -rf -- "$path"; then
    echo "stayed   $path"
    failed=1
    continue
  fi
  echo "$verb  $(in_mb "$size")  $path"
  total=$((total + size))
done <<EOF_LIST
$list
EOF_LIST

if [ "$results_too" = false ]; then
  results | while IFS= read -r path; do
    may_go "$path" || continue
    echo "kept  $(in_mb "$(du -sk -- "$path" | cut -f 1)")  $path (results: --results removes them)"
  done
fi
echo "$verb  $(in_mb "$total") in all, from $tree"
if [ "$apply" = false ]; then
  printf '\nNothing changed. Run with --yes to apply.\n'
fi
exit "$failed"
