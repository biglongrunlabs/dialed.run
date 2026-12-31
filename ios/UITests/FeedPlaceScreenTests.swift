import XCTest

/// Runs that go in over the one being read (design 429).
final class FeedPlaceScreenTests: XCTestCase {
  @MainActor
  func testRunsThatGoInAboveDoNotMoveTheOneBeingRead() {
    checkItStays("@mark_t")
  }

  @MainActor
  func testRunsThatGoInAboveDoNotMoveTheLastOne() {
    checkItStays("A runner")
  }

  @MainActor
  func testAtTheLargestTextRunsThatGoInAboveDoNotMoveTheOneBeingRead() {
    checkItStays("@mark_t", size: "UICTContentSizeCategoryAccessibilityXXXL")
  }

  @MainActor
  func testAtTheLargestTextRunsThatGoInAboveDoNotMoveTheLastOne() {
    checkItStays("A runner", size: "UICTContentSizeCategoryAccessibilityXXXL")
  }

  /// XCTest scrolls to what it presses in one step, with no finger, as an
  /// assistive technology can.
  @MainActor
  func testAtTheLargestTextARunScrolledToInOneStepStays() {
    let page = openFeed("feedGrows", size: "UICTContentSizeCategoryAccessibilityXXXL")
    let reading = page.piece("@mark_t")
    expect(reading, "the second post")
    page.app.move("a swipe up") { page.app.swipeUp(velocity: .slow) }
    let before = closeTheReport(of: "@mark_t", on: page)
    let newest = page.piece("@new_2")
    expectToStay(reading, "the run being read")
    XCTAssertFalse(newest.exists && newest.isHittable, "a run far above")
    XCTAssertTrue(reading.exists, "the run, still there")
    XCTAssertEqual(reading.frame.minY, before, accuracy: 10, "where it was")
  }

  /// Three runs go in over the one being read, which stays where it is.
  @MainActor
  private func checkItStays(_ runner: String, size: String? = nil) {
    let page = openFeed("feedGrows", size: size)
    expect(page.piece("@dana_k"), "the first post")
    let reading = page.piece(runner)
    XCTAssertTrue(page.bring(reading), "the run being read")
    let before = reading.frame.minY

    closeTheReport(of: runner, on: page)
    // Time for the runs to be drawn, which nothing on screen may show.
    let newest = page.piece("@new_2")
    expectToStay(reading, "the run being read")
    keepScreenshot(of: page.app, "feed, runs above")
    XCTAssertFalse(newest.exists && newest.isHittable, "a run far above")
    XCTAssertTrue(reading.exists, "the run, still there")
    XCTAssertEqual(reading.frame.minY, before, accuracy: 10, "where it was")
    for _ in 0 ..< 12 where !newest.isHittable {
      page.app.swipeDown()
    }
    expect(newest, "the newest run, on top")
  }

  @MainActor
  func testANoticeWaitsUntilItsPlaceIsInView() {
    let page = openFeed("feedDrops")
    checkTheNoticeWaits(on: page)
    checkTheNoticeGoes(on: page)
  }

  @MainActor
  func testAtTheLargestTextANoticeWaitsUntilItsPlaceIsInView() {
    checkTheNoticeWaits(on: openFeed("feedDrops", size: "UICTContentSizeCategoryAccessibilityXXXL"))
  }

  @MainActor
  func testAtTheLargestTextTheNoticeGoesOnceTheFeedIsRead() {
    let page = openFeed("feedDrops", size: "UICTContentSizeCategoryAccessibilityXXXL")
    closeTheReport(of: "@dana_k", on: page)
    page.goUp(to: page.dropped)
    expect(page.dropped, "the notice")
    checkTheNoticeGoes(on: page)
  }

  /// The feed cannot be read again. Down the feed that does not move the run
  /// being read, and the notice comes on the way back up.
  @MainActor
  private func checkTheNoticeWaits(on page: AppPage) {
    checkNothingMoves(over: page.piece("@mark_t"), on: page)
    page.goUp(to: page.dropped)
    keepScreenshot(of: page.app, "feed, the notice on the way back")
    expect(page.dropped, "the notice")
  }

  /// The feed can be read again, with the notice up. Down the feed that does
  /// not move the run being read either, and at the top the notice is gone.
  @MainActor
  private func checkTheNoticeGoes(on page: AppPage) {
    checkNothingMoves(over: page.piece("@mark_t"), on: page)
    page.goUp(to: page.button("Find a runner, opens the web"))
    XCTAssertTrue(page.dropped.waitForNonExistence(timeout: .change), "the notice, gone")
  }

  /// The feed is read again while `reading` is on screen, by the report's page
  /// closing.
  @MainActor
  private func checkNothingMoves(over reading: XCUIElement, on page: AppPage) {
    XCTAssertTrue(page.bring(reading), "the run being read")
    let before = reading.frameAtRest().minY
    closeTheReport(of: "@mark_t", on: page)
    // Time for the answer to be drawn, which nothing on screen may show.
    expectToStay(reading, "the run being read")
    XCTAssertFalse(page.dropped.isInView(of: page.app), "a notice, out of sight")
    XCTAssertEqual(reading.frame.minY, before, accuracy: 2, "where it was")
  }

  @MainActor
  func testTheNoticeIsThereAfterAFlickToTheTop() {
    let page = openFeed("feedDrops")
    checkNothingMoves(over: page.piece("@mark_t"), on: page)
    page.app.move("a flick down") { page.app.swipeDown(velocity: .fast) }
    page.goUp(to: page.dropped)
    expect(page.dropped, "the notice")
  }

  @MainActor
  func testTheNoticeIsThereAfterATapOnTheStatusBar() {
    let page = openFeed("feedDrops")
    checkNothingMoves(over: page.piece("@mark_t"), on: page)
    touch("a tap on the status bar") {
      page.app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 60, dy: 20)).tap()
    }
    expect(page.dropped, "the notice")
    XCTAssertTrue(page.dropped.isHittable, "in view")
  }

  /// XCTest scrolls to what it presses in one step, with no finger, as an
  /// assistive technology can.
  @MainActor
  func testTheNoticeIsThereAfterTheFeedIsScrolledInOneStep() {
    let page = openFeed("feedDrops")
    checkNothingMoves(over: page.piece("@mark_t"), on: page)
    page.button("Following").tapAtRest()
    expect(page.dropped, "the notice")
    XCTAssertTrue(page.dropped.isHittable, "in view")
  }

  /// The notice comes with the end of its place at the top of the screen. It
  /// must not push its own place out of view, and go again.
  @MainActor
  func testANoticeWithItsPlaceHalfInViewStays() {
    let page = openFeed("feedDrops")
    let post = page.piece("@dana_k")
    expect(post, "the first post")
    // The runs begin just under the screen's top edge.
    let goingUp = post.frameAtRest().minY - 90
    let start = page.app.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: 0.7))
    page.app.move("a drag up") {
      start.press(
        forDuration: 0.1, thenDragTo: start.withOffset(CGVector(dx: 0, dy: -goingUp)), withVelocity: .slow,
        thenHoldForDuration: 0.5
      )
    }
    closeTheReport(of: "@dana_k", on: page)
    expect(page.dropped, "the notice")
    let place = page.dropped.frameAtRest()
    keepScreenshot(of: page.app, "feed, the notice where its place was half in view")
    expectToStay(page.dropped, "the notice, still there")
    XCTAssertEqual(page.dropped.frame.minY, place.minY, accuracy: 1, "where it came")
  }

  @MainActor
  func testAtTheTopNewRunsShow() {
    let page = openFeed("feedGrows")
    closeTheReport(of: "@dana_k", on: page)
    let newest = page.piece("@new_2")
    expect(newest, "the newest run")
    XCTAssertTrue(newest.isHittable, "in view")
  }
}

@MainActor
private extension AppPage {
  var dropped: XCUIElement {
    text(containing: "Your connection dropped.")
  }

  /// Scrolls up, slowly, until `element` can be pressed.
  func goUp(to element: XCUIElement) {
    for _ in 0 ..< 20 where !element.exists || !element.isHittable {
      app.swipeDown(velocity: .slow)
    }
  }
}

@MainActor
private extension XCUIElement {
  func isInView(of app: XCUIApplication) -> Bool {
    exists && app.frame.intersects(frame)
  }
}

@MainActor
extension XCTestCase {
  func openFeed(
    _ scenario: String, _ theme: XCUIDevice.Appearance? = nil, size: String? = nil
  ) -> AppPage {
    launchStubbed(scenario, on: "feed", theme, size: size)
  }

  @discardableResult
  func closeTheReport(of runner: String, on page: AppPage) -> CGFloat {
    openAndClose("Report this entry", of: runner, on: page)
  }

  /// Opens the page that the post's menu offers, closes the website again, and
  /// waits for the read of the feed that follows. Says where the post's top was
  /// with its menu open.
  @discardableResult
  func openAndClose(_ action: String, of runner: String, on page: AppPage) -> CGFloat {
    let post = page.piece(runner)
    post.press(forDuration: 1)
    let item = page.button("\(action), opens the web")
    expect(item, "the menu")
    keepScreenshot(of: page.app, "feed, a post's menu")
    let top = post.frameAtRest().minY
    item.tapAtRest()
    let close = page.button("Close")
    XCTAssertTrue(close.waitForExistence(timeout: .change), "the website")
    let read = StubSignal.feedRead.expectation()
    close.tapAtRest()
    XCTAssertTrue(close.waitForNonExistence(timeout: .change), "the feed again")
    wait(for: [read], timeout: .change)
    return top
  }
}
