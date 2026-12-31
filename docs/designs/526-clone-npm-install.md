# Design: 526 clone a worktree's npm install (#2374)

## Problem

Each worktree installs its own 1.3 GB of the same `node_modules`. The Mac's
disk held 55 GB of them on 2026-12-26.

## Approach

**`npm run worktrees:install`** (`scripts/worktrees-install.sh`, POSIX sh) in
a new worktree. It clones another worktree's `node_modules` with `cp -cRp`,
and runs `npm ci` when none will do. APFS shares the blocks until one side
writes: measured at 28 to 30 s and 15 to 20 MB (design 525).

- **A source must be the install `npm ci` would make here:** the same
  `package-lock.json`, `.npmrc`, `mise.toml` (the Node version) and
  `allowScripts` (whose install scripts may run), and an install that holds
  exactly the lockfile's packages at its versions and hashes. Only optional
  ones, which npm skips for other platforms, may be missing.
- **Never half an install, or an edited one.** npm writes its list,
  `node_modules/.package-lock.json`, last. The copy is made under another
  name and renamed only if its list is still the source's and it holds no
  file newer than the list, as an `npm install` that stopped partway or a
  package edited by hand would.
- **Left out:** `.cache`, `.mf`, `.vite`, `.vite-temp` and fallow's marker,
  which describe the source's own files. `prepare` runs after, as `npm ci` would run it.
- **It never replaces a `node_modules`.** After a lockfile change it is
  `npm ci`, as before. Linux and other disks get `npm ci` too.
- **What it cannot see:** an edit that kept its file's old date, and an
  install made with `--ignore-scripts`, whose native tools were never built
  and fail when used. `npm ci` is the way out of both.

The lane instructions name the command where they said `npm ci`.

## Contract touches

None. `package.json` gains one script.

## Test plan

Vitest, `node` project, on `ios-machine.ts` with a stub `npm`: a clone with no
caches, then `prepare`; writes that stay apart; `npm ci` for each file that
differs, each way an install can differ from the lockfile, an install under
way or stopped partway, a source that changes during the copy and a copy that
fails; and an
existing `node_modules` left alone.

## Issues

- Part of #2374, which stays open for the shared Swift build folder.

## Open questions

None.
