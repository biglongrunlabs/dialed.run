# Apple Health: the checks only a device can make

The simulator has no Apple Watch, no lock and no real background delivery, so
these are done by hand on an iPhone, most of them with a paired Apple Watch. Do
them once before the friends build, and again after a change to
`ios/Packages/DialedAdapters/Sources/DialedAdapters/Health/`. Record the iOS
version, the date and pass or fail for each, and no device identifier.

## Permission

1. Allow all four types. Log a run says "No runs to log yet".
2. Turn all four off. It says the same, because iOS does not tell the app.
3. Open Settings lands where the screen's words say. If it doesn't, the words
   change: they are `docs/design-deltas/round-72.md`'s, item 10f.
4. Allow all but Walking + Running Distance. Write down whether a run still has
   its distance: Apple does not say.
5. On a new install, allow Health, go to the Home Screen without closing the
   app, and go for a run. One notification arrives, and the run is in the list.

## A finished run

6. End an outdoor run on the watch, the iPhone unlocked and the app closed.
   One notification arrives. Write down how long it took: the owner sets what
   is acceptable.
7. The same with the iPhone locked, then unlocked. One notification, and the
   run is in the list.
8. The same with the app swiped away in the app switcher. Write down what
   happens. The run is in the list at the next open.
9. Open the run. Its start, time and distance match the Fitness app, its
   effort is there when one was given, and an indoor run is marked indoor.
10. A run saved by the watch and by a second app raises one notification.
11. A triathlon workout raises none.
12. On first allowing Health, runs already there raise none.
13. After three runs, a fourth still raises its notification: iOS stops
    waking an app that did not say it had finished.
14. Turn notifications off. No notification, and the run is in the list.
15. Hide previews in Settings, Notifications. The lock screen says "Run ready
    to log".
16. Tap the notification with the app open, in the background and closed. Each
    opens that run.

## A run from another app, with no Apple Watch

For a runner whose watch is a Garmin, for one: Garmin Connect saves the run to
Apple Health after it syncs. Items 6 to 9 then go like this.

17. In Garmin Connect, turn on sharing with Apple Health. Finish a run, sync the
    watch, and look in the Health app until the run is there. Write down how long
    that took: it is not the app's time.
18. One notification arrives after the run reached Health, and the run is in the
    list. Write down how long that took.
19. Open the run. Its start, time and distance match Garmin Connect. Write down
    whether Health has a route, an effort and an indoor flag for it. Without a
    route, the weather is the runner's saved city's.
20. Sync a run more than 12 hours after it ended. There is no notification, and
    it is not in the list.
21. Sync a run that is already on dialed.run from its file. Log it: there is
    still one run on the website, with the kit on it.

## Two accounts on one phone

22. With Health allowed and one account signed out, sign in with another. Log a
    run shows the page before Health's question, and a run finished now brings
    no notification.
23. Continue on that page. Apple's sheet does not come, and the list says "No
    runs to log yet". The next run is noticed.
24. Sign in with the first account again. It is not asked a second time.
