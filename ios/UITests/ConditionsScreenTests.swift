import XCTest

/// Your conditions and its states (iOS-2 item 19; design 429). Its runner
/// follows nobody, so the feed opens on it.
final class ConditionsScreenTests: XCTestCase {
  @MainActor
  func testAMatchSaysHowManyAndWhatTheyWore() {
    let page = open("conditionsMatched")
    expect(page.heading("6 runners logged this"), "how many")
    XCTAssertTrue(page.button("Your conditions").isSelected)
    expect(page.text(containing: "Weather for Portland, OR, United States"), "the place")
    expect(page.text(containing: "Same conditions, feels like 41 to 47 degrees"), "what matched")
    keepScreenshot(of: page.app, "conditions, matched")
    let credit = page.button("Weather data provided by Visual Crossing, opens the web")
    scroll(page, to: credit)
    expect(bar("Bottoms, Most, 5 of 6 runners", on: page), "a bar")
    expect(page.text(containing: "Some added gloves."), "the sentence")
    expect(credit, "the credit")
    keepScreenshot(of: page.app, "conditions, matched, its end")
  }

  @MainActor
  func testAWiderMatchSaysSoInTheDark() {
    let page = open("conditionsWidened", .dark)
    expect(page.text(containing: "so this looks back two weeks."), "how far back")
    keepScreenshot(of: page.app, "conditions, widened")
  }

  @MainActor
  func testTooFewRunnersSaysWhyAndOffersTheCall() {
    let page = open("conditionsTooFew")
    expect(page.heading("Not enough runs yet"), "too few")
    expect(page.text(containing: "too few to show without showing who."), "why")
    keepScreenshot(of: page.app, "conditions, too few")
    let call = page.button("Open the Call")
    scroll(page, to: call)
    call.tap()
    expect(page.screen("call"), "the Call")
  }

  @MainActor
  func testWithNoCityTheWebsiteSetsOne() {
    let page = open("conditionsNoCity")
    expect(page.heading("Where do you run?"), "the question")
    let set = page.button("Set your city, opens the web")
    expect(set, "Set your city")
    keepScreenshot(of: page.app, "conditions, no city")
    set.tap()
    XCTAssertTrue(set.wait(for: \.isHittable, toEqual: false, timeout: 5), "a page over the feed")
  }

  @MainActor
  func testWithNoReadingItNamesThePlace() {
    let page = open("conditionsNoWeather", .dark)
    expect(page.heading("No weather yet"), "No weather yet")
    expect(page.text(containing: "No weather for Portland, OR"), "which place")
    keepScreenshot(of: page.app, "conditions, no weather")
  }

  @MainActor
  func testWithNoConnectionItSaysWhy() {
    let page = open("conditionsOffline")
    expect(page.text(containing: "Your connection dropped."), "the reason")
    expect(page.button("Try again"), "Try again")
    keepScreenshot(of: page.app, "conditions, offline")
  }

  @MainActor
  func testItSaysItIsFindingWeather() {
    let page = open("conditionsLoading")
    expect(page.heading("Finding weather"), "the wait")
    keepScreenshot(of: page.app, "conditions, finding")
  }

  @MainActor
  func testAtTheLargestTextAMatchStillFits() {
    let page = open("conditionsMatched", size: "UICTContentSizeCategoryAccessibilityXXXL")
    let headline = page.heading("6 runners logged this")
    expect(headline, "how many")
    keepScreenshot(of: page.app, "conditions, largest text")
    let bar = bar("Tops, All, 6 of 6 runners", on: page)
    scroll(page, to: bar)
    expect(bar, "a bar")
    for part in [headline, bar] {
      XCTAssertGreaterThanOrEqual(part.frame.minX, 0)
      XCTAssertLessThanOrEqual(part.frame.maxX, page.app.frame.maxX)
    }
    keepScreenshot(of: page.app, "conditions, largest text, its bars")
  }

  @MainActor
  private func open(
    _ scenario: String, _ theme: XCUIDevice.Appearance? = nil, size: String? = nil
  ) -> AppPage {
    launchStubbed(scenario, on: "feed", theme, size: size)
  }

  @MainActor
  private func bar(_ label: String, on page: AppPage) -> XCUIElement {
    page.app.descendants(matching: .any)[label].firstMatch
  }

  @MainActor
  private func scroll(_ page: AppPage, to element: XCUIElement) {
    for _ in 0 ..< 10 where !element.isHittable {
      page.app.swipeUp()
    }
  }
}
