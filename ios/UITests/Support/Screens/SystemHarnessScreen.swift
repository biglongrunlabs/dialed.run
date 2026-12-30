import XCTest

/// The debug screens of `SystemHarness`: one line that says what iOS
/// answered, and a button for each step.
@MainActor
struct SystemHarnessScreen {
  let app: XCUIApplication
  let name: String

  /// The line. It is there from the first moment the screen is.
  var line: XCUIElement {
    app.staticTexts["harness.\(name)"].firstMatch
  }

  func says(_ text: String, file: StaticString = #filePath, line: UInt = #line) {
    let isShown = self.line.wait(for: \.label, toEqual: text, timeout: .system)
    XCTAssertTrue(isShown, "\(name) says \(self.line.label)", file: file, line: line)
  }

  /// What it says once iOS has answered.
  func answer() -> String {
    _ = becomesTrue(within: .system) { line.exists && line.label != "working" }
    return line.label
  }

  func tap(_ step: String, file: StaticString = #filePath, line: UInt = #line) {
    app.buttons["harness.\(step)"].tapAtRest(file: file, line: line)
  }
}
