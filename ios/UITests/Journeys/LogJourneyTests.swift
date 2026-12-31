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
    XCTAssertTrue(page.button("That's it").waitForExistence(timeout: .serverWork), "the earlier run's kit")
    keepScreenshot(of: page.app, "the kit, from the server")
    page.button("That's it").tapAtRest()
    XCTAssertTrue(page.text(containing: "Your connection dropped.").waitForExistence(timeout: .server), "the reason")
    XCTAssertTrue(lost.isLost, "no answer was lost")
    page.button("Try again").tapAtRest()

    XCTAssertTrue(page.screen("verdict").waitForExistence(timeout: .server), "the verdict")
    page.button("Dialed").tapAtRest()
    page.button("Log it").tapAtRest()
    XCTAssertTrue(page.button("Done").waitForExistence(timeout: .server), "Noted")
    keepScreenshot(of: page.app, "noted, from the server")
    page.button("Done").tapAtRest()
    XCTAssertTrue(page.screen("feed").waitForExistence(timeout: .server), "the tab under it")
  }

  /// The kit goes first and its photo after it. The server has the photo and
  /// the phone does not know it, so Next sends the same one again, and nothing
  /// of the kit (#1974, design 529).
  @MainActor
  func testAPhotoOnTheKitGoesUpAfterItAndNextSendsItAgain() async throws {
    let seed = try SeedClient()
    let account = try await seed.account(journey: "log-photo")
    let ids = try await seed.seed("run-waiting", for: account, ["earlierKit": .flag(true)])

    let page = AppPage(app: XCUIApplication())
    page.app.launchEnvironment["DIALED_LOG_RUN"] = ids["runId"]
    page.app.launchArguments += ["-FakeCamera", "photo", "-dialed.blurFaces", "on", "-LosePhotoAnswer"]
    try page.app.launch(as: account)
    XCTAssertTrue(page.button("That's it").waitForExistence(timeout: .serverWork), "the earlier run's kit")
    page.button("Add photo").tapAtRest()
    page.button("Take Photo").tapAtRest()
    page.button("Use this photo").tapAtRest()
    XCTAssertTrue(page.button("Photo 1 of 1").waitForExistence(timeout: .change), "the photo on the kit")
    page.button("That's it").tapAtRest()
    XCTAssertTrue(
      page.text(containing: "The photo didn't upload. Your kit is attached").waitForExistence(timeout: .serverWork),
      "what happened"
    )
    keepScreenshot(of: page.app, "the kit is on, and its photo is not")
    page.button("Next — did it work?").tapAtRest()
    XCTAssertTrue(page.screen("verdict").waitForExistence(timeout: .serverWork), "the verdict")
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
    XCTAssertTrue(page.button("That's it").waitForExistence(timeout: .serverWork), "the earlier run's kit")
    page.button("That's it").tapAtRest()
    XCTAssertTrue(page.text(containing: "Your connection dropped.").waitForExistence(timeout: .server), "the reason")
    XCTAssertTrue(lost.isLost, "no answer was lost")
    page.button("Private").tapAtRest()
    page.button("Try again").tapAtRest()

    XCTAssertTrue(page.screen("verdict").waitForExistence(timeout: .server), "the verdict")
    XCTAssertTrue(page.text(containing: "Only you.").waitForExistence(timeout: .server), "who sees it, from the server")
  }
}
