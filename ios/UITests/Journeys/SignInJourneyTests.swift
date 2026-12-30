import XCTest

/// Signing in for real: the form, the account's gate and the closet, against
/// the lane's own Worker (#1966, design 415).
///
/// It is one journey, because it signs in through the simulator's real
/// Keychain: the session outlives the app, and a second test would start with
/// it. It needs a simulator that nobody is signed in on.
final class SignInJourneyTests: XCTestCase {
  @MainActor
  func testARunnerSignsInGoesRoundTheTabsAndSignsOut() async throws {
    let seed = try SeedClient()
    let account = try await seed.account(journey: "sign-in")
    _ = try await seed.seed("onboarded", for: account)
    _ = try await seed.seed("closet-piece", for: account, ["name": .text("Journey shell")])

    let page = try openLogIn()
    page.field("Email").tapAtRest()
    page.field("Email").typeText("\(account.email)\n")
    let password = page.secureField("Password")
    XCTAssertTrue(page.takesKeyboard(password), "Return goes on to Password")
    password.typeText("\(account.password)x\n")
    let refusal = page.text(containing: "That password doesn't match this email.")
    XCTAssertTrue(refusal.waitForExistence(timeout: .server), "the refusal")

    password.tapAtRest()
    password.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 40))
    password.typeText("\(account.password)\n")
    XCTAssertTrue(page.screen("feed").waitForExistence(timeout: .server), "the feed")
    page.declineToSaveThePassword()
    page.tab("Closet").tapAtRest()
    XCTAssertTrue(page.piece("Journey shell").waitForExistence(timeout: .server), "the runner's piece")
    keepScreenshot(of: page.app, "the closet, from the server")

    page.app.terminate()
    page.app.launch()
    XCTAssertTrue(page.screen("feed").waitForExistence(timeout: .server), "still signed in")
    page.tab("Closet").tapAtRest()
    XCTAssertTrue(page.piece("Journey shell").waitForExistence(timeout: .server), "the piece again")

    for (tab, screen) in [("Feed", "feed"), ("Call", "call"), ("You", "you")] {
      page.tab(tab).tapAtRest()
      XCTAssertTrue(page.screen(screen).waitForExistence(timeout: .change), screen)
      keepScreenshot(of: page.app, "tab, \(screen)")
    }
    page.button("Sign out, On this iPhone").tapAtRest()
    XCTAssertTrue(page.screen("logIn").waitForExistence(timeout: .server), "signed out")
    page.app.terminate()
    page.app.launch()
    XCTAssertTrue(page.screen("logIn").waitForExistence(timeout: .server), "still signed out")
  }

  @MainActor
  private func openLogIn() throws -> AppPage {
    let app = XCUIApplication()
    try app.launchOnTheLanesWorker()
    let page = AppPage(app: app)
    XCTAssertTrue(
      page.screen("logIn").waitForExistence(timeout: .server),
      "not on Log in: erase the simulator if an earlier run left it signed in"
    )
    return page
  }
}
