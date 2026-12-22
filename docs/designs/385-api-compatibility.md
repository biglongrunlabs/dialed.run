# Design: 385 the /v1 compatibility check and the validation corpus

> Lane 33c, wave 33. #1908 (API-07d). Plan: `docs/ios/workplan/02-api.md`
> §API-07d. Decisions D-252 (S-26) and D-255 (S-05).

## Problem

An installed app keeps the contract it was built with, and a deploy changes
the API under it. Nothing yet refuses a change such an app would fail on. And
the app will check what a runner types in Swift, with nothing to hold those
rules to zod's.

## Approach

**`npm run api:compat`** (`scripts/api-compat.sh`) compares `openapi/v1.json`
with an earlier one through oasdiff and fails on a break. I ran 36 kinds of
change through oasdiff 1.43.0. An enum that gains a value is not reported,
because ours are open (the plan's step 2). Its default levels are wrong for us
in two places, which `scripts/api-compat/levels.txt` corrects:

- **A new kind in an open `oneOf`** is an error by default, and oasdiff does not
  see the `{}` beside it. It goes to info: the drift test already refuses a
  `oneOf` that is not open. Without this, the next link outcome (#2133,
  #2135) would fail the check.
- **A removed query parameter** is a warning by default. It goes to error,
  since our rows answer 400 to a parameter they do not declare.

The script first proves itself on six changes whose answers are known, so an
oasdiff release or a level that stopped telling them apart fails the job. A
break made on purpose is one line in `openapi/accepted-breaks.md`.

Not caught, and harmless to an installed app: a renamed `operationId`, an
optional member removed, a new problem code on a status it already answers.

**The corpus** is `openapi/validation-corpus.json`: inputs written by hand in
`test/api/validation-corpus/cases.ts`, each with the verdict of the operation's
own schema (no issues, or each issue's path and code). `npm run openapi`
writes it beside the contract. A test fails while an operation the app calls
takes a member with no refused input. The token's rows are left out: the app
never calls them. PLAT-13 replays it. zod counts a length in code points, and
Swift's `String.count` does not, so the corpus has a password of flags at the
limit and one past it.

## The job (the owner's to apply)

A second job in `api-contract.yml`, which already runs on these paths. It adds
no action, so `actions.lock` stays as it is. The binary is pinned by checksum,
as actionlint's is, at a release eleven days old.

```diff
--- a/.github/workflows/api-contract.yml
+++ b/.github/workflows/api-contract.yml
@@ -16,6 +16,8 @@
       - "openapi/**"
       - "scripts/api-contract.sh"
       - "scripts/api-contract/**"
+      - "scripts/api-compat.sh"
+      - "scripts/api-compat/**"
       - "package-lock.json"
       - ".github/workflows/api-contract.yml"
   push:
@@ -25,6 +27,8 @@
       - "openapi/**"
       - "scripts/api-contract.sh"
       - "scripts/api-contract/**"
+      - "scripts/api-compat.sh"
+      - "scripts/api-compat/**"
       - "package-lock.json"
       - ".github/workflows/api-contract.yml"

@@ -36,6 +40,37 @@
   cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}

 jobs:
+  # Design 385: refuses a change an app built against the last contract
+  # would fail on. The checkout's first parent is main as it was: of the
+  # merge GitHub tests for a pull request, and of the merge main is at.
+  compat:
+    name: No breaking change to /v1
+    runs-on: ubuntu-24.04
+    timeout-minutes: 5
+    env:
+      OASDIFF_VERSION: 1.43.0
+      OASDIFF_SHA256: bbea2c3c731e5f68fca65d459a239cc8cd55b2e9a0b67322c001c0c2d1ffb4c5
+    steps:
+      - uses: step-security/harden-runner@v2.23.0
+        with:
+          egress-policy: audit
+
+      - uses: actions/checkout@v7.0.1
+        with:
+          persist-credentials: false
+          fetch-depth: 2
+      - name: Install oasdiff
+        run: |
+          tarball="oasdiff_${OASDIFF_VERSION}_linux_amd64.tar.gz"
+          curl -fsSL -o "$RUNNER_TEMP/$tarball" \
+            "https://github.com/oasdiff/oasdiff/releases/download/v${OASDIFF_VERSION}/$tarball"
+          echo "$OASDIFF_SHA256  $RUNNER_TEMP/$tarball" | sha256sum -c -
+          tar xzf "$RUNNER_TEMP/$tarball" -C "$RUNNER_TEMP" oasdiff
+      - name: Compare the contract with main's
+        run: npm run api:compat -- HEAD^1
+        env:
+          OASDIFF: ${{ runner.temp }}/oasdiff
+
   schemathesis:
     name: Schemathesis over /v1
     runs-on: ubuntu-24.04
```

**Fail or warn before the App Store release: I recommend fail, from the
start.** TestFlight builds lag a deploy too, a warning on a green job goes
unread, and it costs little: the wave's largest contract change (#1911's
branch, 3,662 lines added) and the new link outcomes both pass. To warn instead, add
`continue-on-error: true` to the last step.

## Contract touches

Schema, routes, bindings, screens: **none**. No answer or input of `/v1`
changes.

## Test plan

- `test/api/validation-corpus.test.ts` (vitest, worker): the committed file is
  the schemas' verdicts; every member the app sends has a refused input; no
  input for a part its row does not read; names are unique.
- `scripts/api-compat.sh` is tested by its own probes on every run. By hand: a
  removed response member fails, the pending `/v1` branches pass, and a bad
  ref or a missing oasdiff fails.

## Issues

- #1908 closes once the job is applied and green on `main`.

## Open questions

- **Later:** the `api-floor/<appVersion>` tags do not exist until a build ships
  and `minimumAppVersion` is served. The script already takes any number of
  refs, so the job then lists the tags still supported.
- The branch that adds `POST /v1/closet/pieces`, `/v1/link-reads` and
  `/v1/call` adds operations the corpus has no inputs for. Whichever merges
  second writes them.
