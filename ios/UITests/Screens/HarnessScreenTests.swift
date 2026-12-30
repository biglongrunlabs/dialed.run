import XCTest

/// The harness against a screen of planted defects, one a launch: what each
/// check finds, and what none of them can (docs/ios/testing.md has the table).
final class HarnessScreenTests: XCTestCase {
  @MainActor
  func testAScreenWithNoDefectPassesTwice() throws {
    let first = try reading(of: "none")
    XCTAssertEqual(first.issues, [])
    XCTAssertEqual(first.tooSmall, [])
    let lines = first.transcript.lines
    XCTAssertEqual(lines.first, "scroll view, id: screen.harness")
    XCTAssertEqual(lines.count { $0 == "text, Row :n" }, 12, "every lazy row, once: \(lines)")
    XCTAssertEqual(lines.last, "button, Save")
    XCTAssertEqual(try reading(of: "none").transcript, first.transcript)
  }

  @MainActor
  func testTheAuditFindsWhatAppleCanSee() throws {
    for (defect, type) in [
      ("contrast", "contrast"), ("unlabelled-shape", "sufficientElementDescription"),
      ("clipped-text", "textClipped"), ("fixed-font", "dynamicType")
    ] {
      let types = try reading(of: defect).issues.map(\.type)
      XCTAssertTrue(types.contains(type), "\(defect): \(types)")
    }
  }

  /// What the two measured rules may not clear (round 73).
  @MainActor
  func testAMeasurementClearsNoPlantedDefect() throws {
    let faint = try reading(of: "contrast")
    XCTAssertEqual(faint.measured, [])
    XCTAssertTrue(faint.issues.contains { $0.type == "contrast" }, "\(faint.issues)")

    let page = AppPage(app: launched("patterned-ground", size: nil))
    let words = try XCTUnwrap(page.scrollIntoTheOpen("Words on stripes")).insetBy(dx: -8, dy: -8)
    let striped = try XCTUnwrap(DrawnText(page.app.screenshot().image, in: words))
    XCTAssertNil(striped.contrast, "not a plain ground")

    let large = AppPage(app: launched("fixed-font", size: "UICTContentSizeCategoryAccessibilityM"))
    XCTAssertNotNil(large.scrollIntoTheOpen("Fixed words"))
    let then = try XCTUnwrap(LargerText("Fixed words", in: large.app.settled(), large.app.screenshot().image))
    let found = try reading(of: "fixed-font", larger: [then])
    XCTAssertEqual(found.measured, [])
    XCTAssertTrue(found.issues.contains { $0.type == "dynamicType" }, "\(found.issues)")
  }

  @MainActor
  func testTheTargetWalkFindsASmallButton() throws {
    let found = try reading(of: "small-button")
    XCTAssertEqual(found.tooSmall.map(\.line), ["button, x"])
  }

  /// A row that scrolls is looked along, and passes. The same row cut off
  /// still fails.
  @MainActor
  func testARowIsClearedOnlyByScrollingIt() throws {
    let names = (1 ... 6).map { "Tile \($0)" }
    let scrolls = try reading(of: "sideways-row", isLargest: true)
    XCTAssertEqual(scrolls.pastTheEdge.map(\.element.label), [])
    XCTAssertEqual(scrolls.neverReached, [])
    let cleared = Set(scrolls.clearedSideways.map(\.label))
    XCTAssertTrue(cleared.isSuperset(of: names.dropFirst(2)), "\(cleared)")

    // Too tall to be whole at any of the page's own stops.
    let tall = try reading(of: "tall-row", isLargest: true)
    XCTAssertEqual(tall.pastTheEdge.map(\.element.label), [])
    XCTAssertTrue(Set(tall.clearedSideways.map(\.label)).isSuperset(of: names.dropFirst(2)))
    XCTAssertEqual(tall.neverReached, [], "each button before the row and after it was on screen")
    XCTAssertEqual(tall.transcript.lines.last, "button, After iiiiiiii", "the page is read to its end")

    let cutOff = try reading(of: "cut-off-row", isLargest: true)
    let past = Set(cutOff.pastTheEdge.map(\.element.label))
    XCTAssertTrue(past.isSuperset(of: names.dropFirst(2)), "\(past)")
    XCTAssertEqual(cutOff.clearedSideways, [])
    XCTAssertFalse(cutOff.neverReached.isEmpty)
  }

  /// Held elsewhere: the label by the icon button's own argument, the traits by
  /// the design system's rules (TEST-04, TEST-06). A finding here means the
  /// harness now sees one, and the table should say so.
  @MainActor
  func testNoCheckSeesAMissingTraitOrASymbolsOwnName() throws {
    for defect in ["unlabelled-symbol", "tappable-text", "fake-heading"] {
      let found = try reading(of: defect)
      XCTAssertEqual(found.issues, [], defect)
      XCTAssertEqual(found.tooSmall, [], defect)
    }
  }

  /// A run that asks for dark, or for the largest text, and is drawn in light
  /// at the ordinary size passes every other test, having shown nothing. So
  /// this reads what was asked for itself, not through `RunOptions`.
  @MainActor
  func testAStubbedScreenIsDrawnAsTheRunAsked() {
    let asked = ProcessInfo.processInfo.environment
    let page = launchStubbed("signedOut", on: "logIn")
    XCTAssertEqual(
      RunOptions.appearance(of: page.app.screenshot().image), asked["DIALED_APPEARANCE"] ?? "light"
    )
    // The button is one line of text, 48 points tall at the ordinary size.
    let height = page.button("Log in").frame.height
    XCTAssertEqual(height > 60, asked["DIALED_SIZE"] == "ax5", "the button is \(height) points tall")
  }

  @MainActor
  private func launched(_ defect: String, size: String?) -> XCUIApplication {
    let app = XCUIApplication()
    RunOptions.current.prepare(app, size: size)
    app.launchEnvironment["DIALED_STUB_SCENARIO"] = "a11y-defects.\(defect)"
    launch(app, until: AppPage(app: app).screen("harness"), "harness")
    return app
  }

  @MainActor
  private func reading(
    of defect: String, isLargest: Bool = RunOptions.current.isLargest, larger: [LargerText] = []
  ) throws -> ScreenReading {
    let app = launched(defect, size: nil)
    let reading = try ScreenReading.of(
      app, screen: "harness", isLargest: isLargest, larger: larger
    )
    app.terminate()
    return reading
  }
}
