# Design: 521 A field's prompt wraps at large text sizes (#2434)

## Problem

While a shop's page is read, an empty field says "Waiting for the page". At the
two largest text sizes those words need more than the field's one line, and iOS
shrinks them to fit. Everything else on the screen grows, and the menus below
wrap the same words. The accessibility contract asks for text that wraps and
never stops growing.

Apple's accessibility check reports it as "Text clipped" only where the field
is in view as the check starts and stays in view as the text grows. In
`testWhileThePageIsReadTheEmptyFieldsWait` that depends on how far a scroll
goes, so it turned the iPhone check red now and then, for changes that had
nothing to do with it.

## Approach

`FormField` in `DialedDesignSystem`:

- **At ordinary sizes** nothing changes: the prompt is the system's own.
- **At the accessibility sizes** the field draws the prompt itself behind the
  empty field. It wraps, and the box grows with it.
- **VoiceOver** gets the words as the empty field's value, and not from the
  drawn text. They are no longer the system's placeholder at these sizes, since
  that would be the shrunken line again.
- **Once something is typed** the field no longer waits, and the box goes back
  to one line.

Not chosen: a field that takes several lines, since a long link would wrap
where the owner asked for one line. Nor an exception in the audit's list: the
check is right here.

`SecureFormField` has no prompt and stays as it is.

## Contract touches

- Schema, routes, bindings: **none**
- Screens: Add a piece by link, while the page is read, at large text sizes

## Test plan

- `testTypingInAFieldThatWaitsKeepsItsHeight` (screen test): at the ordinary
  size.
- `testAFieldThatWaitsFitsItsWordsAtEverySize` (screen test): the field is put
  near the top, and Apple's check has nothing to say. It failed every time
  without the change.
- `testAtTheLargestTextAFieldThatWaitsShowsAllItsWords` (screen test): as high
  as the menu under it, said once, a press on its label puts the cursor in it,
  and typing replaces the words.

## Issues

- Closes: none. Part of #2434.

## Open questions

- Nobody has listened to it with VoiceOver on an iPhone yet.
