# Design: 424 made-up Health runs, and iOS's own alerts, in a journey

> Lane 33c, wave 34. #1962 (TEST-10), on designs 397 (the UI harness), 404 and
> 405 (Health and notifications). Spec: `docs/ios/workplan/05-testing.md`,
> TEST-10.

## Problem

The app's first feature starts with a run in Apple Health and a notification.
A journey can't reach either: a simulator's Health is empty, and the questions
iOS asks sit outside the app.

## Approach

| piece                                | where              | does                                                                                  |
| ------------------------------------ | ------------------ | ------------------------------------------------------------------------------------- |
| `HealthSeed`                         | `DialedDebugHooks` | the made-up runs: `recent-run` (5 km, ended an hour ago) and `old-run` (13 hours ago) |
| `DIALED_SEED_HEALTH=<name>`          | `DialedDebugHooks` | saves one once the app is on screen, in place of any the app saved before             |
| `HealthSeeder`                       | `UITests/Support`  | forgets the permission, sets the key, and answers Apple's sheet                       |
| `Springboard`                        | `UITests/Support`  | answers the alert iOS shows over the app                                              |
| `DIALED_STUB_SCENARIO=system.<name>` | `DialedDebugHooks` | a debug screen on the app's own adapters, for the harness's two journeys              |

- **It never reads a runner's Health.** Saving works only on a simulator, and
  asks to write, not to read. It deletes only what this app saved.
- **The app's own code reads the run back**: the harness uses
  `HealthKitAccess`, `HealthKitWorkoutSource` and `WorkoutCandidate`, so the
  13-hour run is refused by the app's rule and not by the test's.
- **None of it is in a Release app.** The code is `#if DEBUG`. The purpose
  string that writing needs is in `Config/Debug-Info.plist`. `check-release`
  now refuses every key of that file, not one by name, and `build` refuses a
  Debug app that lacks one (#2216).

## Found on iOS 26.5

- The sheet's buttons are `UIA.Health.AuthSheet.AllCategoryButton` and
  `UIA.Health.Allow.Button`, as the plan says.
- **A sheet asked for while another is closing never appears**, and the
  request never returns. The harness has one button per step for this. The
  app must not ask for Health twice in a row either.
- The notification alert's buttons have no identifier, only "Allow" and
  "Don't Allow", so it is answered by its words.
- XCUITest can forget the Health answer. The notification one takes an erased
  simulator (`journeys --fresh`).

## Where this departs from the plan

- **An environment key, not the argument `-seedHealth`.** `CompositionRoot`
  already hands the environment over, and `check-release` finds hook keys by
  how they are read from it.
- **No location setup.** Nothing asks for location until PLAT-15, whose steps
  already include it.

## Contract touches

Schema, bindings, routes, web, entitlements: **none**. The owner approved the
first two of these on 2026-12-23, and the third on 2026-12-30:

- `ios/guardrails-imports.json`: `DialedDebugHooks` may import HealthKit, and
  no other Apple framework that `DialedAdapters` has.
- `ios/project.yml`: a rebuilt Debug app keeps its Debug-only keys. That one
  is on main already (#2216).
- `ios/Config/Debug-Info.plist`: `NSHealthUpdateUsageDescription`, the reason
  Apple asks for before an app may write to Health.

## Test plan

- `SystemHarnessTests` (journeys): each seed is saved and read back; the alert
  is answered, and does not come back on the next launch. Three runs in a row
  passed on an erased simulator, 2026-12-23.
- `ios-loop.node.test.ts`: `build` and `check-release` on the Debug-only keys.
- `ios-release.node.test.ts`: the Debug plist's keys are not in the app's own.

## Issues

Closes #1962, except its check on an iPhone with an Apple Watch, which is the
owner's: `docs/ios/health-device-checklist.md`, items 5 to 8.
