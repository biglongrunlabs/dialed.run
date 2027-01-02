import DialedDomain
import XCTest

/// The checks over every state of the screens met before the tabs. What each
/// one does is in `SignInScreenTests` and `FinishFirstScreenTests`.
final class SignInCheckTests: XCTestCase {
  @MainActor
  func testLogIn() {
    let page = launchStubbed("signedOut", on: "logIn")
    checkScreen(page.app, .logIn, state: "log-in")
  }

  @MainActor
  func testLogInWithNothingFilledIn() {
    let page = launchStubbed("signedOut", on: "logIn")
    page.button("Log in").tapAtRest()
    expect(page.text(containing: "Enter your password."), "log-in-empty", within: .session)
    checkScreen(page.app, .logIn, state: "log-in-empty")
  }

  @MainActor
  func testAWrongPassword() {
    let page = launchStubbed("wrongPassword", on: "logIn")
    page.fillInLogIn()
    expect(page.text(containing: "That password doesn't match this email."), "log-in-wrong-password", within: .session)
    // Focus goes back to the password, and the keyboard comes up with it.
    XCTAssertTrue(page.takesKeyboard(page.secureField("Password")), "back on Password")
    XCTAssertTrue(page.putTheKeyboardAway(), "the keyboard, put away")
    checkScreen(page.app, .logIn, state: "log-in-wrong-password")
  }

  @MainActor
  func testLogInWithNoConnection() {
    let page = launchStubbed("signInOffline", on: "logIn")
    page.fillInLogIn()
    expect(page.text(containing: "Your connection dropped."), "log-in-offline", within: .session)
    checkScreen(page.app, .logIn, state: "log-in-offline")
  }

  @MainActor
  func testAClosedAccount() {
    let page = launchStubbed("accountClosed", on: "logIn")
    page.fillInLogIn()
    expect(page.heading("Account closed"), "log-in-account-closed", within: .session)
    checkScreen(page.app, .logIn, state: "log-in-account-closed")
  }

  /// Over Add a piece's first page, which keeps what was typed. It is short, so
  /// no line of it shows, cut in half, over the sheet's top edge.
  @MainActor
  func testLogInAgain() {
    let page = launchStubbed("linkSessionOver", on: "closet")
    page.button("Add a piece").tapAtRest()
    page.field("Paste a product link").tapAtRest()
    page.app.typeText("janji.com/rover")
    page.button("Continue").tapAtRest()
    expect(page.screen("logInAgain"), "log-in-again")
    checkScreen(page.app, .logInAgain, state: "log-in-again")
  }

  @MainActor
  func testNoUsernameYet() {
    let page = launchStubbed("noUsername", on: "finishFirst")
    expect(page.heading("Pick a username"), "finish-username")
    checkScreen(page.app, .finishFirst, state: "finish-username")
  }

  @MainActor
  func testNewTerms() {
    let page = launchStubbed("newTerms", on: "finishFirst")
    expect(page.heading("Our terms changed"), "finish-terms")
    checkScreen(page.app, .finishFirst, state: "finish-terms")
  }

  @MainActor
  func testNotSetUpYet() {
    let page = launchStubbed("notSetUp", on: "finishFirst")
    expect(page.heading("Finish setting up"), "finish-set-up")
    checkScreen(page.app, .finishFirst, state: "finish-set-up")
  }

  @MainActor
  func testAnAccountBeingDeleted() {
    let page = launchStubbed("leaving", on: "finishFirst")
    expect(page.heading("Keep your account?"), "finish-keep-account")
    checkScreen(page.app, .finishFirst, state: "finish-keep-account")
  }

  @MainActor
  func testASignOutThatFails() {
    let page = launchStubbed("signOutFails", on: "finishFirst")
    page.button("Sign out").tapAtRest()
    expect(page.button("Try again"), "finish-sign-out-fails", within: .session)
    checkScreen(page.app, .finishFirst, state: "finish-sign-out-fails")
  }

  @MainActor
  func testABuildTooOld() {
    let page = launchStubbed("tooOld", on: "update")
    expect(page.heading("Update dialed.run"), "update")
    checkScreen(page.app, .update, state: "update")
  }
}
