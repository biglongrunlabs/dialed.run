import XCTest

/// The alerts iOS itself shows over the app.
@MainActor
struct Springboard {
  private let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  var alert: XCUIElement {
    system.alerts.firstMatch
  }

  /// Allows what the alert that is up asks for. Its buttons have no
  /// identifier on iOS 26.5, only their words.
  func allow(file: StaticString = #filePath, line: UInt = #line) {
    guard alert.waitForExistence(timeout: .system) else {
      XCTFail("no system alert appeared", file: file, line: line)
      return
    }
    alert.buttons["Allow"].firstMatch.tapAtRest(file: file, line: line)
    XCTAssertTrue(alert.waitForNonExistence(timeout: .change), "the alert stayed up", file: file, line: line)
  }
}
