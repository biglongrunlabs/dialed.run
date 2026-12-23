# Design: 421 iOS app icon and launch screen (wave 34, lane design-ios)

## Problem

DES-16a (#1968): the TestFlight build needs its icon and launch screen, as
ruled (iOS-1 item 8): the website's [d] on ink in the default and dark
appearances, in three layers, and a launch screen that is `--ground` alone.

## Approach

- **The launch screen is already built** (#1945, in #2194): `design-gen`
  writes the `LaunchBackground` colour and `project.yml` names it. This lane
  only takes its pictures.
- **`design-gen` also writes `ios/App/Resources/AppIcon.icon`**, the document
  Icon Composer reads: a JSON file and an SVG for each layer.
  `scripts/design/ios-app-icon.ts` takes the shapes from `public/favicon.svg`
  and the colours from the contract, and stops when the two disagree.
  `--check` holds the files, as it does the other assets.
- **Written, not assembled by hand.** The workplan leaves the assembly to the
  owner because the format was unknown. Apple publishes no schema that we
  found, so the proof is Apple's own tools: `ictool` (in Icon Composer 1.6)
  draws the document in all six appearances, and `actool` compiles it.
- **The ground is named for dark as well.** With one fill, iOS puts a grey
  gradient behind the mark in dark, and the ruling says ink in both.
- **Flat** (owner, 2026-12-23, from pictures of both). Apple's default bevels
  the mark, shades it and mutes the pink. The website's mark has none of that.
  The system still lights the icon's edge.
- **Clear and tinted are iOS's own**, as ruled, but for the brackets' grey. iOS
  draws both from brightness alone, and pink came out too faint to see beside
  the letter. The brackets take the contract's `hairline-2` there: easy to see,
  and still quieter than the letter (owner, 2026-12-23, from pictures).

## Contract touches

- Schema, routes, bindings, queues, crons: **none**.
- `ios/project.yml` (the owner's): the two lines that said there is no icon yet
  are gone (owner, 2026-12-23). Xcode's default name is `AppIcon`.
- Protected path, for the owner's label: `scripts/`.

## Test plan

- `test/ios/design-gen.node.test.ts` (vitest, `node`: it reads the disk): the
  committed icon is what the favicon and the contract give; a changed colour,
  shape or place stops the generator by name.
- By eye, for the owner: the Home Screen in default, dark, clear and tinted,
  and the launch screen in both themes, on a simulator.

## Issues

- Closes: #1968 once the TestFlight build shows both.

## Open questions

None.
