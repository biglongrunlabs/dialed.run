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

  @MainActor
  func testTheTargetWalkFindsASmallButton() throws {
    let found = try reading(of: "small-button")
    XCTAssertEqual(found.tooSmall.map(\.line), ["button, x"])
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
  private func reading(of defect: String) throws -> ScreenReading {
    let app = RunOptions.current.app(scenario: "a11y-defects.\(defect)")
    launch(app, until: AppPage(app: app).screen("harness"), "harness")
    let reading = try ScreenReading.of(app, screen: "harness", isLargest: RunOptions.current.isLargest)
    app.terminate()
    return reading
  }
}
