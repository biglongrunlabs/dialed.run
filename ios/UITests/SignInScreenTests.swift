import XCTest

/// Log in (iOS-2 item 1; design 415).
final class SignInScreenTests: XCTestCase {
  @MainActor
  func testSigningInOpensTheFeed() {
    let page = launchStubbed("signedOut", on: "logIn")
    keepScreenshot(of: page.app, "log in")
    signIn(page)
    expect(page.screen("feed"), "the feed", within: .session)
    XCTAssertTrue(page.screen("logIn").waitForNonExistence(timeout: .session), "log in, gone")
  }

  @MainActor
  func testAWrongPasswordSaysSoAndKeepsWhatWasTyped() {
    let page = launchStubbed("wrongPassword", on: "logIn")
    signIn(page)
    let reason = page.text(containing: "That password doesn't match this email.")
    expect(reason, "the reason", within: .session)
    // Focus goes back to the password a moment later, and the reason stays.
    expectToStay(reason, "the reason")
    XCTAssertEqual(page.field("Email").value as? String, "runner@example.com")
    keepScreenshot(of: page.app, "wrong password")
  }

  @MainActor
  func testAPageThatMayNotOpenYetSaysSo() throws {
    let page = launchStubbed("websiteStaysShut", on: "logIn")
    page.button("Create an account, opens the web").tapAtRest()
    let waiting = page.text(containing: "Getting the website ready.")
    expect(waiting, "the wait")
    keepScreenshot(of: page.app, "website, waiting")
    try StubOrder.websiteIsLate.give()
    expect(page.text(containing: "The website isn't ready yet."), "the wait, too long")
    keepScreenshot(of: page.app, "website, late")
    page.button("Try again").tapAtRest()
    expect(waiting, "the wait, again")
    page.closeTheWebsite()
    XCTAssertTrue(waiting.waitForNonExistence(timeout: .change), "the sheet, put away")
    XCTAssertTrue(page.screen("logIn").isHittable, "log in")
  }

  @MainActor
  func testAPageThatWaitedOpensByItself() throws {
    let page = launchStubbed("websiteOpensLate", on: "logIn")
    page.button("Privacy policy, opens the web").tapAtRest()
    let waiting = page.text(containing: "Getting the website ready.")
    expect(waiting, "the wait")
    try StubOrder.websiteIsLate.give()
    let late = page.text(containing: "The website isn't ready yet.")
    expect(late, "the wait, too long")
    try StubOrder.websiteIsClear.give()
    XCTAssertTrue(late.waitForNonExistence(timeout: .change), "the page did not open")
    XCTAssertFalse(waiting.exists, "it waits again")
    page.closeTheWebsite()
    keepScreenshot(of: page.app, "log in, after the page")
    XCTAssertTrue(page.button("Privacy policy, opens the web").isHittable, "log in")
  }

  @MainActor
  func testAPageThatMayNotOpenYetSaysSoInDarkAtTheLargestText() throws {
    let page = launchStubbed(
      "websiteStaysShut", on: "logIn", .dark, size: "UICTContentSizeCategoryAccessibilityXXXL"
    )
    let link = page.button("Privacy policy, opens the web")
    XCTAssertTrue(page.reach(link), "Privacy policy")
    link.tapAtRest()
    expect(page.text(containing: "Getting the website ready."), "the wait")
    keepScreenshot(of: page.app, "website, waiting, dark, largest text")
    try StubOrder.websiteIsLate.give()
    let again = page.button("Try again")
    expect(again, "the wait, too long")
    XCTAssertTrue(page.reach(again), "Try again")
    keepScreenshot(of: page.app, "website, late, dark, largest text")
    page.closeTheWebsite()
    XCTAssertTrue(again.waitForNonExistence(timeout: .change), "the sheet, put away")
  }

  @MainActor
  func testEmptyFieldsAreAskedFor() {
    let page = launchStubbed("signedOut", on: "logIn")
    page.button("Log in").tapAtRest()
    expect(
      page.text(containing: "Enter your email address."), "the email's message", within: .session
    )
    expect(page.text(containing: "Enter your password."), "the password's message")
  }

  @MainActor
  func testNoConnectionSaysNothingWasSignedIn() {
    let page = launchStubbed("signInOffline", on: "logIn", .dark)
    signIn(page)
    expect(page.text(containing: "Your connection dropped."), "the reason", within: .session)
    keepScreenshot(of: page.app, "sign-in with no connection")
  }

  @MainActor
  func testAClosedAccountSaysWhy() {
    let page = launchStubbed("accountClosed", on: "logIn")
    signIn(page)
    expect(page.heading("Account closed"), "the notice", within: .session)
    keepScreenshot(of: page.app, "closed account")
  }

  @MainActor
  func testTheLargestTextStillReachesTheButton() {
    let page = launchStubbed(
      "signedOut", on: "logIn", size: "UICTContentSizeCategoryAccessibilityXXXL"
    )
    page.app.move("a swipe up") { page.app.swipeUp() }
    expect(page.button("Log in"), "the button")
    keepScreenshot(of: page.app, "log in, largest text")
  }

  @MainActor
  private func signIn(_ page: AppPage) {
    page.field("Email").tapAtRest()
    page.field("Email").typeText("runner@example.com\n")
    XCTAssertTrue(page.takesKeyboard(page.secureField("Password")), "Return goes on to Password")
    page.secureField("Password").typeText("a long enough password\n")
  }
}
