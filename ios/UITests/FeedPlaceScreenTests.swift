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
    page.app.swipeUp(velocity: .slow)
    let before = closeTheReport(of: "@mark_t", on: page)
    let newest = page.piece("@new_2")
    _ = newest.waitForExistence(timeout: 3)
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
    // Time for the runs to go in, which nothing on screen may show.
    let newest = page.piece("@new_2")
    _ = newest.waitForExistence(timeout: 3)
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
  func testANoticeThatComesAboveDoesNotMoveTheRunBeingRead() {
    checkANoticeMovesNothing()
  }

  @MainActor
  func testAtTheLargestTextANoticeThatComesAboveDoesNotMoveTheRunBeingRead() {
    checkANoticeMovesNothing(size: "UICTContentSizeCategoryAccessibilityXXXL")
  }

  /// The feed cannot be read again, and then it can: the notice comes and goes
  /// over the run being read, which stays where it is.
  @MainActor
  private func checkANoticeMovesNothing(size: String? = nil) {
    let page = openFeed("feedDrops", size: size)
    let reading = page.piece("@mark_t")
    XCTAssertTrue(page.bring(reading), "the run being read")
    let before = reading.frame.minY
    let notice = page.text(containing: "Your connection dropped.")

    closeTheReport(of: "@mark_t", on: page)
    XCTAssertTrue(notice.waitForExistence(timeout: .change), "the notice, above")
    keepScreenshot(of: page.app, "feed, a notice above")
    XCTAssertEqual(reading.frame.minY, before, accuracy: 10, "where it was, once the notice came")

    let withNotice = reading.frame.minY
    closeTheReport(of: "@mark_t", on: page)
    XCTAssertTrue(notice.waitForNonExistence(timeout: .change), "the notice, gone")
    keepScreenshot(of: page.app, "feed, the notice gone")
    XCTAssertEqual(reading.frame.minY, withNotice, accuracy: 10, "where it was, once it went")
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
extension XCTestCase {
  func openFeed(
    _ scenario: String, _ theme: XCUIDevice.Appearance? = nil, size: String? = nil
  ) -> AppPage {
    launchStubbed(scenario, on: "feed", theme, size: size)
  }

  /// Opens the report from the post's menu, and closes the website again. Says
  /// where the post's top was with its menu open.
  @discardableResult
  func closeTheReport(of runner: String, on page: AppPage) -> CGFloat {
    let post = page.piece(runner)
    post.press(forDuration: 1)
    let report = page.button("Report this entry, opens the web")
    expect(report, "the menu")
    keepScreenshot(of: page.app, "feed, a post's menu")
    let top = post.frame.minY
    report.tap()
    let close = page.button("Close")
    XCTAssertTrue(close.waitForExistence(timeout: .change), "the website")
    close.tap()
    XCTAssertTrue(close.waitForNonExistence(timeout: .change), "the feed again")
    return top
  }
}
