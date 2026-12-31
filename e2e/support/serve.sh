#!/bin/sh
# Starts one worker's app server for Playwright (#461, design 516):
#
#   E2E_SERVER_HOME=<its folder> PORT=<its port> CLOUDFLARE_ENV=<its vars' name> \
#     sh e2e/support/serve.sh dev|preview [keep]
#
# The server gets a copy of `.wrangler/state` as the run found it, so
# every worker starts from the same migrated database and none opens the
# original. `keep` gives it the original instead, for a styling capture,
# whose later runs read what an earlier one seeded.
#
# playwright.config.ts has already written the server's vars to
# `<its folder>/.dev.vars` (e2e/garmin/stub-origin.ts).

set -eu

server=$1
home=$E2E_SERVER_HOME

# The local runtime asks Cloudflare what `request.cf` should say. Off, it
# uses a value of its own (#2438: no test run reaches a real site).
export CLOUDFLARE_CF_FETCH_ENABLED=false

if [ ! -d .wrangler/state ]; then
  echo "e2e: no local database. Run npm run db:migrate:local:core, :weather and :ops first." >&2
  exit 1
fi
rm -rf "$home/.wrangler" "$home/dist" "$home/src"
mkdir -p "$home/.wrangler"
if [ "${2:-}" = keep ]; then
  ln -s "$PWD/.wrangler/state" "$home/.wrangler/state"
else
  cp -R .wrangler/state "$home/.wrangler/state"
fi

# Dev reads `.dev.vars.<name>` beside wrangler.jsonc.
if [ "$server" = dev ]; then
  cp "$home/.dev.vars" ".dev.vars.$CLOUDFLARE_ENV"
  exec npm run dev
fi

# `vite preview` takes its Worker, and the vars beside it, from the folder
# it is pointed at, so each server has a `dist/` of its own. TanStack Start
# wants `src/` there too, and writes its route tree again: a copy, because
# through a link it would rewrite the repo's.
mkdir -p "$home/.wrangler/deploy" "$home/dist"
cp .wrangler/deploy/config.json "$home/.wrangler/deploy/config.json"
cp -R dist/server "$home/dist/server"
ln -s "$PWD/dist/client" "$home/dist/client"
cp -R src "$home/src"
cp "$home/.dev.vars" "$home/dist/server/.dev.vars"
exec npx vite preview "$home" --config vite.config.ts --port "$PORT" --strictPort
