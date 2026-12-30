import XCTest

/// The Call over the real API: the answer the website gives the same accounts
/// (`e2e/call/call.journey.spec.ts`), either side of the verdicts it needs.
final class CallJourneyTests: XCTestCase {
  @MainActor
  private func open(_ scenario: String) async throws -> AppPage {
    let seeds = try SeedClient()
    let account = try await seeds.account(journey: scenario)
    _ = try await seeds.seed(scenario, for: account)
    let app = XCUIApplication()
    try app.launch(as: account)
    let page = AppPage(app: app)
    XCTAssertTrue(page.tab("Call").waitForExistence(timeout: .server), "the tabs")
    page.tab("Call").tapAtRest()
    XCTAssertTrue(page.screen("call").waitForExistence(timeout: .server), "the Call")
    return page
  }

  @MainActor
  func testOneVerdictShortThereIsTheCount() async throws {
    let page = try await open("call-learning")
    XCTAssertTrue(page.heading("1 more verdict").waitForExistence(timeout: .serverWork), "the count")
    expect(page.text(containing: "14 of 15 verdicts counted"), "the progress")
    keepScreenshot(of: page.app, "one verdict short")
  }

  @MainActor
  func testTheCallNamesTheKitAndAsksForAnotherHour() async throws {
    let page = try await open("call-ready")
    XCTAssertTrue(page.heading("Wear this").waitForExistence(timeout: .serverWork), "the verb")
    expect(page.text(containing: "Race singlet"), "the usual singlet")
    expect(page.text(containing: "Split shorts"), "the usual shorts")
    keepScreenshot(of: page.app, "the call")

    page.bringToTheMiddle(page.button("Workout"))
    page.button("Workout").tapAtRest()
    expect(page.group(saying: ", workout"), "the hour, for a workout")

    // The day the Call opens on turns with the time the test runs at.
    page.hourButton.tapAtRest()
    expect(page.heading("When"), "the sheet")
    page.button("Today").tapAtRest()
    page.button(beginning: "Now").tapAtRest()
    page.button("Show this hour").tapAtRest()
    expect(page.button(beginning: "Today, "), "the hour asked for")
    XCTAssertTrue(page.button("Workout").isSelected, "the effort is kept")
    keepScreenshot(of: page.app, "the call, now")
  }
}
