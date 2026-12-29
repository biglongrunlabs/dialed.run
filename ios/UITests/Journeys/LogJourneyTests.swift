import XCTest

/// Logging a run for real: its kit, its verdict and Noted, against the lane's
/// own Worker (#1974, design 432). The run is on the server already, until the
/// list of runs ready to log opens one (#1972).
final class LogJourneyTests: XCTestCase {
  /// The kit is saved the first time, and the app never hears. The second try
  /// is answered with that kit. The server does so under any key, so this does
  /// not show that the key is the same one: KitModelTests does.
  @MainActor
  func testAKitWhoseAnswerIsLostIsSavedOnceAndTheRunReachesNoted() async throws {
    let seed = try SeedClient()
    let account = try await seed.account(journey: "log")
    let ids = try await seed.seed("run-waiting", for: account, ["earlierKit": .flag(true)])
    let lost = try LostAnswer(to: "POST /v1/kits HTTP", from: XCUIApplication.lanesWorker())
    defer { lost.close() }

    let page = AppPage(app: XCUIApplication())
    page.app.launchEnvironment["DIALED_LOG_RUN"] = ids["runId"]
    try await page.app.launch(as: account, on: lost.open())
    XCTAssertTrue(page.button("That's it").waitForExistence(timeout: 60), "the earlier run's kit")
    keepScreenshot(of: page.app, "the kit, from the server")
    page.button("That's it").tap()
    XCTAssertTrue(page.text(containing: "Your connection dropped.").waitForExistence(timeout: 30), "the reason")
    XCTAssertTrue(lost.isLost, "no answer was lost")
    page.button("Try again").tap()

    XCTAssertTrue(page.screen("verdict").waitForExistence(timeout: 30), "the verdict")
    page.button("Dialed").tap()
    page.button("Log it").tap()
    XCTAssertTrue(page.button("Done").waitForExistence(timeout: 30), "Noted")
    keepScreenshot(of: page.app, "noted, from the server")
    page.button("Done").tap()
    XCTAssertTrue(page.screen("closet").waitForExistence(timeout: 20), "where it came from")
  }

  /// The kit landed, and the runner has changed who sees it since. That is
  /// another thing to save, so the kit on the server is changed (#2269).
  @MainActor
  func testAChoiceMadeAfterALostAnswerIsOnTheKit() async throws {
    let seed = try SeedClient()
    let account = try await seed.account(journey: "log-change")
    let ids = try await seed.seed("run-waiting", for: account, ["earlierKit": .flag(true)])
    let lost = try LostAnswer(to: "POST /v1/kits HTTP", from: XCUIApplication.lanesWorker())
    defer { lost.close() }

    let page = AppPage(app: XCUIApplication())
    page.app.launchEnvironment["DIALED_LOG_RUN"] = ids["runId"]
    try await page.app.launch(as: account, on: lost.open())
    XCTAssertTrue(page.button("That's it").waitForExistence(timeout: 60), "the earlier run's kit")
    page.button("That's it").tap()
    XCTAssertTrue(page.text(containing: "Your connection dropped.").waitForExistence(timeout: 30), "the reason")
    XCTAssertTrue(lost.isLost, "no answer was lost")
    page.button("Private").tap()
    page.button("Try again").tap()

    XCTAssertTrue(page.screen("verdict").waitForExistence(timeout: 30), "the verdict")
    XCTAssertTrue(page.text(containing: "Only you.").waitForExistence(timeout: 10), "who sees it, from the server")
  }
}
