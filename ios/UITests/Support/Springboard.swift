import XCTest

/// The alerts iOS itself shows over the app.
@MainActor
struct Springboard {
  private let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  var alert: XCUIElement {
    system.alerts.firstMatch
  }

  /// Taps the banner of a notification that comes, whatever app is in front.
  func openNotification(titled title: String, file: StaticString = #filePath, line: UInt = #line) {
    let banner = system.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier == 'NotificationShortLookView' AND label CONTAINS %@", title))
      .firstMatch
    guard banner.waitForExistence(timeout: .system) else {
      XCTFail("no notification came:\n\(system.debugDescription)", file: file, line: line)
      return
    }
    // Not at rest first: a banner leaves by itself after a few seconds.
    banner.tap()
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
