import XCTest

/// The feed and its other states (iOS-2 items 8 and 15; design 429).
final class FeedScreenTests: XCTestCase {
  @MainActor
  func testAPostIsOneStopThatSaysTheRun() {
    let page = openFeed("feedFull")
    let post = page.piece("@dana_k")
    expect(post, "the first post")
    for part in ["Verdict: Dialed", "Photo 1 of 2", "8.1 miles", "41 degrees, Light rain"] {
      XCTAssertTrue(post.label.contains(part), post.label)
    }
    expect(page.button("Find a runner, opens the web"), "Find a runner")
    keepScreenshot(of: page.app, "feed")
  }

  @MainActor
  func testShowMoreGoesOnToTheEnd() {
    let page = openFeed("feedFull", .dark)
    press("Show more", on: page)
    let end = page.text(containing: "That's everyone you follow")
    scroll(page, to: end)
    expect(end, "the end")
    expect(page.piece("A runner"), "a runner with no username")
    keepScreenshot(of: page.app, "feed, the end")
  }

  @MainActor
  func testWhenMoreDoesNotComeThePostsStay() {
    let page = openFeed("feedNoMore")
    press("Show more", on: page)
    expect(page.text(containing: "Couldn't load more"), "what failed")
    let again = page.button("Try again")
    expect(again, "Try again")
    XCTAssertTrue(again.wait(for: \.isHittable, toEqual: true, timeout: .change), "clear of Log a run")
    expect(page.piece("@mark_t"), "the last post")
    keepScreenshot(of: page.app, "feed, no more")
  }

  @MainActor
  func testWithNobodyFollowedItOffersToFindARunner() {
    let page = openFeed("feedNobody")
    let following = page.button("Following")
    expect(following, "Following")
    XCTAssertFalse(following.isSelected, "it opens on Your conditions")
    following.tap()
    expect(page.heading("Nobody yet"), "Nobody yet")
    expect(page.text(containing: "Follow runners you already know"), "what to do")
    expect(page.button("Find a runner, opens the web"), "Find a runner")
    keepScreenshot(of: page.app, "feed, nobody")
    let meanwhile = page.button("Meanwhile: what people wore in your conditions")
    scroll(page, to: meanwhile)
    meanwhile.tap()
    expect(page.heading("No weather yet"), "Your conditions again")
  }

  @MainActor
  func testWithNothingSharedItSaysSo() {
    let page = openFeed("feedQuiet")
    expect(page.text(containing: "shared a run yet."), "nothing shared")
    keepScreenshot(of: page.app, "feed, quiet")
  }

  @MainActor
  func testWithNoConnectionThereIsOnlyTheReason() {
    let page = openFeed("feedOffline")
    expect(page.text(containing: "Your connection dropped."), "the reason")
    expect(page.button("Try again"), "Try again")
    keepScreenshot(of: page.app, "feed, offline")
  }

  @MainActor
  func testWhileItLoadsPostsHoldTheirPlaces() {
    let page = openFeed("feedLoading")
    expect(page.heading("Feed"), "the title")
    XCTAssertTrue(page.isSomethingDrawn(under: page.button("Following")), "the posts' places")
    XCTAssertFalse(page.piece("@dana_k").exists, "a post")
    keepScreenshot(of: page.app, "feed, loading")
  }

  @MainActor
  func testAtTheLargestTextAPostStillFits() {
    let page = openFeed("feedFull", size: "UICTContentSizeCategoryAccessibilityXXXL")
    let post = page.piece("@dana_k")
    expect(post, "the first post")
    XCTAssertGreaterThanOrEqual(post.frame.minX, page.app.frame.minX)
    XCTAssertLessThanOrEqual(post.frame.maxX, page.app.frame.maxX)
    keepScreenshot(of: page.app, "feed, largest text")
    let yesterday = page.piece("@mark_t")
    scroll(page, to: yesterday)
    expect(yesterday, "a post from yesterday")
    keepScreenshot(of: page.app, "feed, largest text, a post from yesterday")
  }

  @MainActor
  func testAPostOpensItsRun() {
    let page = openFeed("feedFull")
    open("@dana_k", on: page)
    expect(page.heading("@dana_k’s run"), "whose run it is")
    keepScreenshot(of: page.app, "run")
    let last = page.button("Report this entry, opens the web")
    scroll(page, to: last)
    expect(last, "the last row")
    expect(page.text(containing: "Janji Rover Half-zip"), "a piece")
    XCTAssertFalse(page.button("Did it work?, opens the web").exists)
    keepScreenshot(of: page.app, "run, its end")
  }

  /// The whole post opens its run, but for the credit in it.
  @MainActor
  func testTheWeatherCreditOpensItsOwnPage() {
    let page = openFeed("feedFull")
    let post = page.piece("@dana_k")
    expect(post, "the first post")
    let credit = page.button("Weather data provided by Visual Crossing, opens the web")
    let logRun = page.button("Log a run")
    for _ in 0 ..< 8 where credit.frame.maxY > logRun.frame.minY {
      page.app.swipeUp(velocity: .slow)
    }
    XCTAssertLessThanOrEqual(credit.frame.maxY, logRun.frame.minY, "the credit, in the clear")
    XCTAssertLessThan(credit.frame.width, page.app.frame.width / 2, "no wider than its words")
    credit.tap()
    XCTAssertTrue(post.wait(for: \.isHittable, toEqual: false, timeout: .change), "a page over the feed")
    XCTAssertFalse(page.screen("entry").exists, "the run")
  }

  @MainActor
  func testTheRunnersOwnRunAsksForItsVerdict() {
    let page = openFeed("feedFull", .dark)
    press("Show more", on: page)
    let own = page.piece("@stub")
    scroll(page, to: own)
    own.tap()
    expect(page.heading("Your run"), "Your run")
    expect(page.text(containing: "Hidden while we check"), "the review")
    expect(page.button("Did it work?, opens the web"), "the verdict")
    keepScreenshot(of: page.app, "run, own")
    let last = page.button("Change or delete this entry, opens the web")
    scroll(page, to: last)
    expect(last, "the last row")
  }

  @MainActor
  func testARunThatIsGoneGoesBackToTheFeed() {
    let page = openFeed("feedRunGone")
    open("@dana_k", on: page)
    expect(page.button("Find a runner, opens the web"), "the feed")
    expect(page.piece("@dana_k"), "its posts")
  }

  /// Three runs go in over the one being read, which stays where it is.
  @MainActor
  func testRunsThatGoInAboveDoNotMoveTheOneBeingRead() {
    let page = openFeed("feedGrows")
    let reading = page.piece("@mark_t")
    expect(reading, "the second post")
    page.app.swipeUp(velocity: .slow)
    XCTAssertTrue(reading.isHittable, "the run being read")
    let before = reading.frame.minY

    closeTheReport(of: "@mark_t", on: page)
    // Time for the runs to go in, which nothing on screen may show.
    let newest = page.piece("@new_2")
    _ = newest.waitForExistence(timeout: 3)
    XCTAssertFalse(newest.exists && newest.isHittable, "a run far above")
    XCTAssertEqual(reading.frame.minY, before, accuracy: 10, "where it was")
    keepScreenshot(of: page.app, "feed, runs above")
    for _ in 0 ..< 6 where !newest.isHittable {
      page.app.swipeDown()
    }
    expect(newest, "the newest run, on top")
  }

  @MainActor
  func testAtTheTopNewRunsShow() {
    let page = openFeed("feedGrows")
    closeTheReport(of: "@dana_k", on: page)
    let newest = page.piece("@new_2")
    expect(newest, "the newest run")
    XCTAssertTrue(newest.isHittable, "in view")
  }

  /// Log a run is a page of the shell's, so the feed has to be told it closed.
  @MainActor
  func testARunLoggedOnTheWebsiteShowsOnceItsPageIsPutAway() {
    let page = openFeed("feedGrows")
    expect(page.piece("@dana_k"), "the first post")
    page.button("Log a run").tap()
    page.closeTheWebsite()
    expect(page.piece("@new_2"), "the newest run")
  }

  @MainActor
  func testPullingItDownBringsAPhotoThatFailed() {
    // In dark a post with no photo is as dark as one with it.
    let page = openFeed("feedGrows", .light)
    let post = page.piece("@dana_k")
    expect(post, "the first post")
    XCTAssertFalse(page.isPhotoDrawn(in: post), "a photo that failed")
    keepScreenshot(of: page.app, "feed, a photo that failed")
    let start = post.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.05))
    start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: 400)))
    expect(page.piece("@new_2"), "the feed, read again")
    scroll(page, to: post)
    XCTAssertTrue(page.isPhotoDrawn(in: post), "the photo")
    keepScreenshot(of: page.app, "feed, the photo")
  }

  /// A press and hold offers what the run's own page does (iOS-1 item 7g).
  @MainActor
  func testHoldingAnothersPostOffersToReportIt() {
    let page = openFeed("feedFull")
    closeTheReport(of: "@dana_k", on: page)
    press("Show more", on: page)
    let own = page.piece("@stub")
    scroll(page, to: own)
    own.press(forDuration: 1)
    XCTAssertFalse(page.button("Report this entry, opens the web").exists, "on their own run")
  }

  /// Opens the report from the post's menu, and closes the website again.
  @MainActor
  private func closeTheReport(of runner: String, on page: AppPage) {
    page.piece(runner).press(forDuration: 1)
    let report = page.button("Report this entry, opens the web")
    expect(report, "the menu")
    keepScreenshot(of: page.app, "feed, a post's menu")
    report.tap()
    let close = page.button("Close")
    XCTAssertTrue(close.waitForExistence(timeout: .change), "the website")
    close.tap()
    XCTAssertTrue(close.waitForNonExistence(timeout: .change), "the feed again")
  }

  @MainActor
  func testAtTheLargestTextARunStillFits() {
    let page = openFeed("feedFull", size: "UICTContentSizeCategoryAccessibilityXXXL")
    open("@dana_k", on: page)
    let last = page.button("Report this entry, opens the web")
    keepScreenshot(of: page.app, "run, largest text")
    scroll(page, to: last)
    expect(last, "the last row")
    XCTAssertLessThanOrEqual(last.frame.maxX, page.app.frame.maxX)
    keepScreenshot(of: page.app, "run, largest text, its end")
  }

  @MainActor
  private func open(_ runner: String, on page: AppPage) {
    let post = page.piece(runner)
    expect(post, runner)
    post.tap()
  }

  @MainActor
  private func openFeed(
    _ scenario: String, _ theme: XCUIDevice.Appearance? = nil, size: String? = nil
  ) -> AppPage {
    launchStubbed(scenario, on: "feed", theme, size: size)
  }

  @MainActor
  private func press(_ name: String, on page: AppPage) {
    let button = page.button(name)
    expect(button, name)
    scroll(page, to: button)
    button.tap()
  }

  @MainActor
  private func scroll(_ page: AppPage, to element: XCUIElement) {
    for _ in 0 ..< 8 where !element.isHittable {
      page.app.swipeUp()
    }
  }
}
