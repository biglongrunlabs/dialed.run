import XCTest

/// The following feed, read from the lane's own Worker (#1975, design 429).
final class FeedJourneyTests: XCTestCase {
  @MainActor
  func testARunnerReadsTheRunsOfThoseTheyFollow() async throws {
    let seed = try SeedClient()
    let account = try await seed.account(journey: "feed")
    _ = try await seed.seed("following-feed", for: account)

    let app = XCUIApplication()
    try app.launch(as: account)
    let page = AppPage(app: app)
    XCTAssertTrue(page.screen("feed").waitForExistence(timeout: 30), "the feed")

    // Every seeded run was dialed. The one shared last comes first, whenever it
    // was run.
    let posts = page.posts(saying: "Verdict: Dialed")
    let latest = posts.firstMatch
    XCTAssertTrue(latest.waitForExistence(timeout: 30), "the run shared last")
    XCTAssertTrue(latest.label.hasPrefix("@"), latest.label)
    let name = latest.label.prefix { $0 != "," }
    keepScreenshot(of: app, "the feed, from the server")

    app.swipeUp()
    let earlier = posts.matching(NSPredicate(format: "NOT label BEGINSWITH %@", String(name)))
      .firstMatch
    XCTAssertTrue(earlier.waitForExistence(timeout: 5), "the run shared first")
    keepScreenshot(of: app, "the feed, further down")

    app.swipeDown(velocity: .fast)
    app.swipeDown()
    XCTAssertTrue(latest.waitForExistence(timeout: 20), "the run, read again")
    XCTAssertFalse(page.button("Try again").exists, "a read that failed")
  }

  /// What floats over the feed stays readable over any photo (#1970).
  @MainActor
  func testPhotosScrollPastWhatFloatsOverThem() async throws {
    let seed = try SeedClient()
    let account = try await seed.account(journey: "feed-photos")
    _ = try await seed.seed("photo-feed", for: account)

    let app = XCUIApplication()
    try app.launch(as: account)
    let page = AppPage(app: app)
    XCTAssertTrue(page.screen("feed").waitForExistence(timeout: 30), "the feed")
    XCTAssertTrue(
      page.posts(saying: "Verdict: Dialed").firstMatch.waitForExistence(timeout: 30), "a run"
    )
    for step in 1 ... 7 {
      keepScreenshot(of: app, "photos, \(step)")
      app.swipeUp(velocity: .slow)
    }
    XCTAssertTrue(page.button("Log a run").isHittable, "Log a run")
  }
}
