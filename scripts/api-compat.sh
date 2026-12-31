#!/bin/sh
# `npm run api:compat` (design 385): refuses a change to openapi/v1.json
# that an app built against an earlier one would fail on (D-255).
#
#   npm run api:compat                 against where this branch left main
#   npm run api:compat -- <ref>...     against the document at each ref
#
# oasdiff must be on the PATH, or named by OASDIFF: the workflow installs
# the release it pins, and on a Mac `brew install oasdiff` does.
#
# scripts/api-compat/levels.txt moves some of oasdiff's levels, and
# takes no comments, so why is here:
#
# - response-property-one-of-added and response-body-one-of-added, to
#   info: every `oneOf` the API answers has `{}` beside it, so an app
#   already reads a kind it does not know. oasdiff sees that of an enum
#   and not of a `oneOf`. test/api/openapi-drift.test.ts holds the
#   document to it ("answers nothing a later deploy's answer would be
#   refused at").
# - response-property-one-of-removed, response-body-one-of-removed and
#   response-property-enum-value-removed, to err: a kind or a value that
#   is gone or renamed is one an installed app has a screen for and no
#   longer gets. It reads the new one without failing, and can show
#   nothing for it.
# - request-parameter-removed, to err: a row refuses a parameter it does
#   not declare, so an app that still sends one gets a 400.
# - request-parameter-pattern-changed and request-property-pattern-changed,
#   to err: oasdiff cannot tell a pattern that takes less from one that
#   takes more, so each is asked about.
#
# A break made on purpose is a line in openapi/accepted-breaks.md.
#
# POSIX sh because a TypeScript file under this repo's eslint config may
# not spawn a command (as scripts/e2e-ci.sh).

set -eu

root=$(git rev-parse --show-toplevel)
cd "$root"
oasdiff=${OASDIFF:-oasdiff}
if ! command -v "$oasdiff" > /dev/null; then
  echo "api:compat needs oasdiff (brew install oasdiff), or OASDIFF set to it" >&2
  exit 2
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

format=text
if [ "${GITHUB_ACTIONS:-}" = true ]; then format=githubactions; fi

# compare <before> <after>: 0 when nothing breaks, 1 when something does,
# and anything else when oasdiff could not say. It fetches nothing a
# document names.
compare() {
  "$oasdiff" breaking --fail-on ERR --format "$format" \
    --allow-external-refs=false \
    --severity-levels scripts/api-compat/levels.txt \
    --err-ignore openapi/accepted-breaks.md \
    "$1" "$2"
}

# probe <0|1> <change> <jq program>: the comparison answers as it should
# to a change whose answer is known, so a release or a level that stopped
# telling them apart fails here and passes nothing.
probe() {
  jq "$3" scripts/api-compat/probe.json > "$work/after.json"
  answered=0
  compare scripts/api-compat/probe.json "$work/after.json" \
    > "$work/said" 2>&1 || answered=$?
  if [ "$answered" -ne "$1" ]; then
    echo "api:compat cannot be trusted: $2 answered $answered, not $1" >&2
    cat "$work/said" >&2
    exit 2
  fi
}

thing='.components.schemas.Thing'
shapes='(.components.schemas | .ShapeRound, .ShapeSquare)'
answer='.paths["/outcome"].get.responses["200"].content["application/json"].schema'
lost='{"$ref": "#/components/schemas/Lost"}'
body='.paths["/thing"].post.requestBody.content["application/json"].schema'
probe 1 "a removed response member" \
  "del($thing.properties.name) | $thing.required -= [\"name\"]"
probe 1 "a removed query parameter" \
  '.paths["/thing"].get.parameters = []'
probe 1 "a tightened query parameter" \
  '.paths["/thing"].get.parameters[0].schema.maxLength = 3'
probe 1 "a changed pattern of a query parameter" \
  '.paths["/thing"].get.parameters[1].schema.pattern = "^[0-9]{2}:00$"'
probe 1 "a changed pattern of a body's member" \
  "$body.properties.code.pattern = \"^[a-c]+$\""
probe 1 "a value of an open enum renamed" \
  "$thing.properties.color.anyOf[0].enum = [\"blue\"]"
probe 1 "a kind of an open oneOf renamed" \
  "$thing.properties.outcome.anyOf[0].oneOf = [$lost]"
probe 1 "an answer's kind renamed" "$answer.oneOf = [$lost]"
probe 1 "a member taken from every kind a body may be" \
  "$shapes |= del(.properties.note)"
probe 1 "a tighter member in every kind a body may be" \
  "$shapes |= (.properties.name.maxLength = 3)"
probe 0 "a new optional member in every kind a body may be" \
  "$shapes |= (.properties.size = {type: \"string\"})"
probe 0 "a new response member" \
  "$thing.properties.extra = {type: \"string\"}"
probe 0 "a new value of an open enum" \
  "$thing.properties.color.anyOf[0].enum += [\"blue\"]"
probe 0 "a new kind of an open oneOf" \
  "$thing.properties.outcome.anyOf[0].oneOf += [$lost]"
probe 0 "a new kind of an answer" "$answer.oneOf += [$lost]"

if [ "$#" -eq 0 ]; then set -- "$(git merge-base origin/main HEAD)"; fi
broke=0
for ref in "$@"; do
  echo "openapi/v1.json against $ref"
  answered=0
  compare "$ref:openapi/v1.json" openapi/v1.json || answered=$?
  if [ "$answered" -gt 1 ]; then exit "$answered"; fi
  if [ "$answered" -eq 1 ]; then broke=1; fi
done
if [ "$broke" -eq 1 ]; then
  echo "An app built against the earlier contract fails on this one." >&2
  echo "Keep what it reads and sends, or see openapi/accepted-breaks.md." >&2
fi
exit "$broke"
