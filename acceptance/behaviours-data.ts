/**
 * The behaviour catalog (#1039 §6): each id names one thing a runner sees,
 * in one line drawn from the logging loop (`docs/product.md` §The v1
 * logging loop) and the journeys' `Covers:` lines. Every id is covered by
 * exactly one spec's `Covers:` line, and a spec cites only ids from here
 * (`test/architecture/acceptance-catalog.node.test.ts`). A journey keeps citing
 * screen ids; it never cites one of these.
 */
export const behaviours = {
  "closet.add-piece": "A piece added to the closet is in it, untried (F, C).",
  "closet.piece-needs-a-name":
    "A piece with no name is refused at its name (F).",
  "closet.retired-keeps-its-miles":
    "A retired piece stays in the closet, marked retired, with its runs and its miles: retire, don't delete (Y).",
  "closet.open-piece":
    "A piece opened by its runner shows its record, and no other runner can open it (G).",
  "closet.paste-link":
    "A pasted link starts being read, pasted again it is the same read, and text that is no link is refused (F).",
  "closet.bands-worn":
    "A piece says how many bands it has a record in, and one never worn says none (G).",
  "closet.piece-photo":
    "A photo put on a piece opens for its runner and no other, and once taken off it opens for nobody (G).",
  "launch.let-in":
    "A new runner with a confirmed address and a handle is let in, in Fahrenheit and miles until they choose, with onboarding still to do (O0, R-52).",
  "session.sign-in":
    "A runner signs in with their password, and a wrong one signs nobody in (Au1).",
  "session.sign-out": "Signing out ends that session, and nobody else's (Y).",
  "session.sign-out-everywhere":
    "Signing out everywhere ends the runner's sessions on every device, and nobody else's (Y).",
  "runs.log-by-hand":
    "A run entered by hand is in the runner's runs with its distance and time, and no verdict yet (R1, R).",
  "health.one-run":
    "A workout from the runner's Apple Health is one run in their log however often it is sent, and only they can open it (design 379).",
  "verdict.on-the-run":
    "A verdict given on a kit is its run's verdict, and the run counts on every piece in the kit (A2, A3).",
  "kit.picker":
    "The picker for a run offers every piece in the closet but a retired one, and says which kit the run already has (A2).",
  "kit.suggested":
    "A run in weather like one before is offered the kit worn then (A2).",
  "kit.change-pieces":
    "A kit already on a run is changed to hold other pieces, and only by its own runner (A2).",
  "kit.open":
    "A kit opens with its pieces and its verdict, for its own runner always and for another only once it is shared (D, D-109).",
  "kit.photo":
    "A photo put on a shared kit opens for its runner and for no other while it is being checked, and for nobody once taken off (A2, D).",
  "kit.band-record":
    "A verdict counts in the band its run felt like and in no other, and so do the pieces worn (A3, G).",
  "feed.shared-reaches-followers":
    "A shared kit reaches the following feed of a runner who follows its runner (E1).",
  "feed.private-stays-out":
    "A private kit never reaches a follower's feed (D-109).",
  "call.below-threshold":
    "A runner with fewer counted verdicts than the threshold gets no Call yet, and the verdict that reaches it changes that (C0, design 194).",
  "call.counts-down":
    "Below the threshold, the Call says how many verdicts are still to go, and of how many (C0, design 194).",
  "call.flagged-not-chosen":
    "A piece the runner flagged as too much at a feel is not the Call's pick at that feel (B1, design 194).",
  "call.cohort-five-runners":
    "The cohort shows in a Call only once five runners have judged the band (D-108, design 194).",
} as const satisfies Readonly<Record<string, string>>;
