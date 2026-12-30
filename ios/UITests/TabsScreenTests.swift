import XCTest

/// The signed-in app's tabs, Log a run above them, and the You tab's list
/// (iOS-1 item 7a, iOS-2 items 11 and 26; design 428).
final class TabsScreenTests: XCTestCase {
  @MainActor
  func testEachTabShowsItsOwnScreenUnderLogARun() {
    let page = launchStubbed("closetFull", on: "closet")
    for (tab, screen) in [("Feed", "feed"), ("Call", "call"), ("You", "you"), ("Closet", "closet")] {
      page.tab(tab).tapAtRest()
      expect(page.screen(screen), screen)
      expect(page.button("Log a run"), "Log a run on \(tab)")
      keepScreenshot(of: page.app, "tab, \(screen)")
    }
  }

  @MainActor
  func testYouListsTheWebsitesPagesInDark() {
    let page = launchStubbed("closetFull", on: "closet", .dark)
    page.tab("You").tapAtRest()
    for row in ["Your runs", "Your profile", "Settings", "Terms", "Privacy policy"] {
      expect(page.button("\(row), opens the web"), row)
    }
    keepScreenshot(of: page.app, "you, dark")
  }

  @MainActor
  func testAtTheLargestTextSignOutIsStillReached() {
    let page = launchStubbed(
      "closetFull", on: "closet", size: "UICTContentSizeCategoryAccessibilityXXXL"
    )
    page.tab("You").tapAtRest()
    XCTAssertTrue(page.reach(page.button("Sign out, On this iPhone")), "Sign out")
    keepScreenshot(of: page.app, "you, largest text")
  }

  @MainActor
  func testSigningOutGoesBackToLogIn() {
    let page = launchStubbed("closetFull", on: "closet")
    page.tab("You").tapAtRest()
    page.button("Sign out, On this iPhone").tapAtRest()
    expect(page.screen("logIn"), "log in", within: .session)
    XCTAssertTrue(page.tab("You").waitForNonExistence(timeout: .change), "the tabs, gone")
  }
}
