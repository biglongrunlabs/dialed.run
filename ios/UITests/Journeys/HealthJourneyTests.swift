import XCTest

/// A run from Apple Health, logged for real: the app notices it, its
/// notification is tapped, and it reaches Noted on the lane's own Worker
/// (#1972, design 524).
///
/// It is one journey, because it signs in through the simulator's real
/// Keychain, as `SignInJourneyTests` does, and signs out at its end. Where
/// Health was read up to is kept between launches only for such a runner.
final class HealthJourneyTests: XCTestCase {
  @MainActor
  func testASyncedRunIsNoticedAndLoggedFromItsNotification() async throws {
    continueAfterFailure = false
    let seed = try SeedClient()
    let account = try await seed.account(journey: "health")
    _ = try await seed.seed("onboarded", for: account)
    _ = try await seed.seed("closet-piece", for: account, ["name": .text("Journey shell")])

    let page = AppPage(app: XCUIApplication())
    let health = HealthSeeder.reset(page.app)
    try page.app.launchOnTheLanesWorker()
    page.signIn(as: account)
    page.setUpHealth(health, Springboard())
    let isEmpty = page.text(containing: "No runs to log yet").waitForExistence(timeout: .server)
    XCTAssertTrue(isEmpty, "a run from before it was set up")
    keepScreenshot(of: page.app, "no runs yet")

    // The run comes after the first look, from an app that says nothing of a
    // route, an effort or a treadmill. It is found at the next start: Apple's
    // sheet for saving it lies over the start that saves it.
    page.app.terminate()
    page.app.launchEnvironment["DIALED_SEED_HEALTH"] = "synced-run"
    page.app.launch()
    health.allowAll()
    XCTAssertTrue(page.screen("feed").waitForExistence(timeout: .server), "the feed")
    page.app.terminate()
    page.app.launchEnvironment["DIALED_SEED_HEALTH"] = nil
    page.app.launch()
    Springboard().openNotification(titled: "What did you wear?")
    XCTAssertTrue(page.screen("attachKit").waitForExistence(timeout: .serverWork), "the run it names")
    keepScreenshot(of: page.app, "the run from its notification")

    page.toggle("Journey shell").tapAtRest()
    page.button("Next — did it work?").tapAtRest()
    XCTAssertTrue(page.screen("verdict").waitForExistence(timeout: .server), "the verdict")
    page.button("Dialed").tapAtRest()
    page.button("Log it").tapAtRest()
    XCTAssertTrue(page.button("Done").waitForExistence(timeout: .server), "Noted")
    page.button("Done").tapAtRest()
    XCTAssertTrue(page.screen("feed").waitForExistence(timeout: .server), "the tab behind it")
    XCTAssertFalse(page.button(containing: "ready to log").exists, "it is not waiting any more")

    page.tab("You").choose()
    page.button("Sign out, On this iPhone").tapAtRest()
    XCTAssertTrue(page.screen("logIn").waitForExistence(timeout: .server), "signed out")

    // The notification was for the stay before this one.
    page.signIn(as: account)
    XCTAssertFalse(page.screen("attachKit").waitForExistence(timeout: .hold), "the old run opened by itself")
    page.tab("You").choose()
    page.button("Sign out, On this iPhone").tapAtRest()
    XCTAssertTrue(page.screen("logIn").waitForExistence(timeout: .server), "signed out again")
  }
}

@MainActor
private extension AppPage {
  func signIn(as account: SeedClient.Account) {
    XCTAssertTrue(
      screen("logIn").waitForExistence(timeout: .server),
      "not on Log in: erase the simulator if an earlier run left it signed in"
    )
    field("Email").tapAtRest()
    field("Email").typeText("\(account.email)\n")
    let password = secureField("Password")
    XCTAssertTrue(takesKeyboard(password), "Return goes on to Password")
    password.typeText("\(account.password)\n")
    XCTAssertTrue(screen("feed").waitForExistence(timeout: .server), "the feed")
    declineToSaveThePassword()
  }

  /// Both questions are Apple's, each after a page of ours. iOS asks about
  /// notifications once in a simulator's life.
  func setUpHealth(_ health: HealthSeeder, _ springboard: Springboard) {
    button("Log a run").tapAtRest()
    button("Set it up").tapAtRest()
    button("Continue").tapAtRest()
    health.allowAll()
    if text(containing: "Know when a run is ready").waitForExistence(timeout: .offer) {
      button("Continue").tapAtRest()
      springboard.allow()
    }
  }
}
