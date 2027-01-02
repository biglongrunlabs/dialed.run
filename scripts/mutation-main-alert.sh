#!/bin/sh
# Main's result, where a coordinator will see it (#876; resilience law 6).
# Run by `.github/workflows/mutation.yml`'s `main-status` job after every full
# Mutation run on main, whatever started it, and by `ios.yml`'s `night` job
# after a night at the largest text size (design 528), which names its title:
#
#   sh scripts/mutation-main-alert.sh <run id> <success|failure> <commit> [title]
#
# failure: comments on the open issue of that title, "Mutation is red on main"
#          unless one is given, with the run, the commit and the jobs that
#          failed, or opens that issue.
# success: closes the open issue, if there is one, saying which run is green.
#
# Re-runnable (law 1): a run already named in the issue is not reported
# twice. DRY_RUN=1 prints what it would do and changes nothing, so it can
# be tried locally against a past run (where the viewer is you, so the
# workflow's earlier comments are not counted). Needs `gh` with
# issues:write and actions:read, and `jq`.
set -eu

run=${1:?run id}
result=${2:?success or failure}
commit=${3:?commit}
title=${4:-Mutation is red on main}
case "$title" in
"Mutation is red on main")
  what="Mutation run" jobs="Mutation score"
  none="No shard failed: the scopes job or the gate itself did. See the run."
  advice="Fix forward: a survivor here turns every PR that touches the file red (\`mutation.yml\`'s header)."
  ;;
"The largest text is red on main")
  what="run at the largest text size" jobs="iOS app"
  none="No screen test ran: the job before them failed. See the run."
  advice="No pull request runs these tests at that size, so nothing else says so. The run keeps its report and pictures for 3 days."
  ;;
*)
  echo "mutation-main-alert: no such alert: $title" >&2
  exit 2
  ;;
esac
repo=${GH_REPO:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}
url="https://github.com/$repo/actions/runs/$run"

act() {
  if [ "${DRY_RUN:-}" = 1 ]; then
    echo "dry run: gh $*"
  else
    gh "$@"
  fi
}

# The alert is the workflow's own issue: one the Actions account opened,
# with this exact title. Only that account's text counts as "already
# reported": the issue body it wrote and the comments it posted. The
# choice is made here, in jq, rather than left to gh's search, so the
# script's test can see it. Needs `jq` (present on GitHub's runners).
bot="app/github-actions"
issues=$(gh issue list --repo "$repo" --state open --author "$bot" --limit 100 \
  --search "\"$title\" in:title" --json number,title,author)
open=$(printf '%s' "$issues" | jq -r --arg title "$title" --arg bot "$bot" \
  'map(select(.title == $title and .author.login == $bot)) | .[0].number // empty')

if [ -n "$open" ]; then
  thread=$(gh issue view "$open" --repo "$repo" --json body,comments)
  own=$(printf '%s' "$thread" |
    jq -r '.body, (.comments[] | select(.viewerDidAuthor) | .body)')
else
  own=""
fi

if printf '%s\n' "$own" | grep -qF "actions/runs/$run"; then
  echo "run $run is already on #$open"
  exit 0
fi

case "$result" in
failure)
  # The list is a detail of the alert, so a failed read costs the list and
  # not the alert.
  shards=$(gh run view "$run" --repo "$repo" --json jobs --jq '.jobs[]
    | select(.name | startswith("'"$jobs"'"))
    | select(.conclusion != "success" and .conclusion != "skipped")
    | "- \(.name): \(.conclusion) (\(.url))"') ||
    shards="The failed jobs could not be read. See the run."
  body=$(printf '%s\n\n%s\n\n%s\n' \
    "Main's $what $url went red on $commit." \
    "${shards:-$none}" \
    "$advice This issue closes itself when a run on main is green again.")
  if [ -n "$open" ]; then
    act issue comment "$open" --repo "$repo" --body "$body"
  else
    act issue create --repo "$repo" --title "$title" --body "$body" \
      --label area:testing --label kind:build --label sev:important
  fi
  ;;
success)
  if [ -n "$open" ]; then
    act issue close "$open" --repo "$repo" --comment "Main's $what $url is green on $commit."
  else
    echo "main is green and no alert is open"
  fi
  ;;
*)
  echo "mutation-main-alert: result must be success or failure, not $result" >&2
  exit 2
  ;;
esac
