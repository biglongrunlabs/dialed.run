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
    XCTAssertTrue(again.wait(for: \.isHittable, toEqual: true, timeout: 5), "clear of Log a run")
    expect(page.piece("@mark_t"), "the last post")
    keepScreenshot(of: page.app, "feed, no more")
  }

  @MainActor
  func testWithNobodyFollowedItOffersToFindARunner() {
    let page = openFeed("feedNobody")
    expect(page.heading("Nobody yet"), "Nobody yet")
    expect(page.text(containing: "Follow runners you already know"), "what to do")
    expect(page.button("Find a runner, opens the web"), "Find a runner")
    keepScreenshot(of: page.app, "feed, nobody")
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
    XCTAssertFalse(page.button("Find a runner, opens the web").exists)
    keepScreenshot(of: page.app, "feed, offline")
  }

  @MainActor
  func testWhileItLoadsPostsHoldTheirPlaces() {
    let page = openFeed("feedLoading")
    expect(page.heading("Feed"), "the title")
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
    XCTAssertTrue(post.wait(for: \.isHittable, toEqual: false, timeout: 5), "a page over the feed")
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
    _ scenario: String, _ theme: XCUIDevice.Appearance = .light,
    size: String = "UICTContentSizeCategoryL"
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
