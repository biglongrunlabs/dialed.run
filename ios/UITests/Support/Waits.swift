import Foundation
import XCTest

/// How long a test waits. XCUITest looks about once a second, and a busy
/// machine can take several to draw: a wait of two seconds gets two looks.
extension TimeInterval {
  /// For what should come, or go. It ends as soon as that is so, and a pass
  /// takes no longer for it.
  static let change: TimeInterval = 15
  /// For what should stay. All of it is spent on a pass.
  static let hold: TimeInterval = 2
  /// For signing in and out. It is short on purpose: a longer one would hide a
  /// screen that is slow for a runner.
  static let session: TimeInterval = 5
  /// For the Home Screen to take over. That is up to iOS, not the app, and a
  /// busy machine has taken 16 seconds.
  static let homeScreen: TimeInterval = 60
  /// For Apple's browser to draw its own Close. It is another program, which
  /// starts with the first page a run opens: on CI it has taken 30 seconds,
  /// with its sheet open and blank.
  static let browser: TimeInterval = 60
  /// For an answer from the local server that a journey runs against, and what
  /// it changes on screen.
  static let server: TimeInterval = 30
  /// For the server's slower work: the Call, or a photo it checks.
  static let serverWork: TimeInterval = 60
  /// For what iOS may offer and often does not, such as saving a password. All
  /// of it is spent when nothing comes.
  static let offer: TimeInterval = 5
  /// For one look at something that is asked about again.
  static let look: TimeInterval = 2
  /// For the first screen after a launch, and nothing else: a new simulator has
  /// taken 27 seconds. `launch(_:until:_:)` logs how long each one took.
  static let launch: TimeInterval = 60
}

@MainActor
extension XCUIElement {
  /// Whether this can be pressed for all of `duration`, the end included.
  /// Not `wait(for: \.isHittable, toEqual: false, timeout:)`, which passes such
  /// a test only by running out: XCTest then stops a look it is in the middle
  /// of, and records that look as a failure.
  func staysHittable(for duration: TimeInterval) -> Bool {
    let end = Date.now.addingTimeInterval(duration)
    var isLast = false
    while exists, isHittable {
      if isLast {
        return true
      }
      RunLoop.current.run(until: .now.addingTimeInterval(0.25))
      isLast = Date.now >= end
    }
    return false
  }
}

@MainActor
extension XCTestCase {
  /// Checks that something is there, and still is a moment later. `state` says
  /// what else to read when it is not.
  func expectToStay(
    _ element: XCUIElement, _ what: String, state: () -> String = { "" },
    file: StaticString = #filePath, line: UInt = #line
  ) {
    guard element.waitForExistence(timeout: .change) else {
      XCTFail("\(what) never came. \(state())", file: file, line: line)
      return
    }
    if element.waitForNonExistence(timeout: .hold) {
      let now = element.exists ? "and is back" : "and is gone"
      XCTFail("\(what) went, \(now). \(state())", file: file, line: line)
    }
  }

  /// Launches the app and waits for its first screen. How long that took goes to
  /// the test's log, as a warning if the screen was slower than `.change`: CI
  /// shows a warning on a pass too.
  func launch(_ app: XCUIApplication, until screen: XCUIElement, _ what: String) {
    let clock = ContinuousClock()
    let launch = clock.measure { app.launch() }
    var hasCome = false
    let wait = clock.measure { hasCome = screen.waitForExistence(timeout: .launch) }
    let isSlow = wait > .seconds(TimeInterval.change)
    let line = """
    \(isSlow ? "warning: " : "")the launch took \(launch.components.seconds) s, \
    then "\(what)" \(wait.components.seconds) s: \(name)

    """
    FileHandle.standardError.write(Data(line.utf8))
    XCTAssertTrue(hasCome, what)
  }
}
