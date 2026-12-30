import XCTest

/// Log a run: Health's offer, the page before each of Apple's questions, and
/// the runs ready to log (design 417).
final class RunsScreenTests: XCTestCase {
  @MainActor
  func testSettingUpHealthAsksEachQuestionOnItsOwnPage() {
    let page = openedLogARun("runsNotSetUp")
    expect(page.button("Set it up"), "Health's offer")
    expect(page.button("Enter a run by hand, opens the web"), "entering by hand")
    keepScreenshot(of: page.app, "log a run, before Health")
    page.button("Set it up").tapAtRest()
    expect(page.text(containing: "Your runs, from Apple Health"), "the page before Health's sheet")
    XCTAssertFalse(page.button("Close").exists, "a page before a question has only Continue")
    keepScreenshot(of: page.app, "before Apple Health's sheet")
    page.button("Continue").tapAtRest()
    expect(page.text(containing: "Know when a run is ready"), "the page before notifications")
    keepScreenshot(of: page.app, "before the notification question")
    page.button("Continue").tapAtRest()
    expect(page.button(containing: "6.2 miles"), "the list")
  }

  @MainActor
  func testARunInTheListOpensItsFlowAndBackReturns() {
    let page = openedLogARun("runsReady")
    expect(page.button(containing: "Indoor"), "the indoor run")
    keepScreenshot(of: page.app, "ready to log")
    page.button(containing: "6.2 miles").tapAtRest()
    expect(page.screen("attachKit"), "the kit")
    expect(page.button("That's it"), "the suggestion")
    page.back.tapAtRest()
    expect(page.screen("logRun"), "the list again")
  }

  @MainActor
  func testARunWithNoDistanceIsLoggedAndLeavesTheList() {
    let page = openedLogARun("runsReady")
    page.button(containing: "48 minutes 12 seconds").tapAtRest()
    expect(page.screen("runDistance"), "how far")
    page.field("Distance (mi)").tapAtRest()
    page.field("Distance (mi)").typeText("5")
    page.button("Next").tapAtRest()
    expect(page.button("That's it"), "the suggestion")
    page.button("That's it").tapAtRest()
    page.button("A bit cold").tapAtRest()
    page.button("Log it").tapAtRest()
    page.button("Done").tapAtRest()
    expect(page.screen("closet"), "the tab it came from")
    page.button("Log a run").tapAtRest()
    expect(page.button(containing: "6.2 miles"), "the list")
    XCTAssertFalse(page.button(containing: "48 minutes 12 seconds").exists, "the logged run")
  }

  @MainActor
  func testWithNoRunsItSaysWhereToCheck() {
    let page = openedLogARun("runsNoneYet", .dark)
    expect(page.text(containing: "No runs to log yet"), "why it is empty")
    expect(page.button("Open Settings"), "the way to check")
    keepScreenshot(of: page.app, "no runs yet, dark")
    page.button("Close").tapAtRest()
    expect(page.screen("closet"), "the tab it came from")
  }

  @MainActor
  func testWithoutAppleHealthARunIsEnteredByHand() {
    let page = openedLogARun("runsNoHealth")
    expect(page.button("Enter a run by hand, opens the web"), "entering by hand")
    XCTAssertFalse(page.button("Set it up").exists)
  }

  @MainActor
  func testTheSystemsAuditPassesInEachState() throws {
    for scenario in ["runsReady", "runsNoneYet", "runsNoHealth", "runsNotSetUp"] {
      try openedLogARun(scenario).app.audit(for: .screen)
    }
  }

  @MainActor
  func testTheSystemsAuditPassesOnThePagesBeforeAppleAsks() throws {
    let page = openedLogARun("runsNotSetUp")
    page.button("Set it up").tapAtRest()
    expect(page.text(containing: "Your runs, from Apple Health"), "the page before Health's sheet")
    try page.app.audit(for: .screen)
    page.button("Continue").tapAtRest()
    expect(page.text(containing: "Know when a run is ready"), "the page before notifications")
    try page.app.audit(for: .screen)
  }

  @MainActor
  func testAtTheLargestTextContinueIsStillReached() {
    let page = openedLogARun(
      "runsNotSetUp", size: "UICTContentSizeCategoryAccessibilityXXXL"
    )
    keepScreenshot(of: page.app, "log a run, largest text")
    for _ in 0 ..< 6 where !page.button("Set it up").isHittable {
      page.app.swipeUp()
    }
    page.button("Set it up").tapAtRest()
    expect(page.text(containing: "Your runs, from Apple Health"), "the page before Health's sheet")
    XCTAssertTrue(page.button("Continue").isHittable, "Continue")
    keepScreenshot(of: page.app, "before Apple Health's sheet, largest text")
  }
}

@MainActor
private extension XCTestCase {
  /// The scenario's closet, with Log a run opened over it.
  func openedLogARun(
    _ scenario: String, _ theme: XCUIDevice.Appearance = .light,
    size: String = "UICTContentSizeCategoryL"
  ) -> AppPage {
    let page = launchStubbed(scenario, on: "closet", theme, size: size)
    page.button("Log a run").tapAtRest()
    expect(page.screen("logRun"), "Log a run")
    return page
  }
}
