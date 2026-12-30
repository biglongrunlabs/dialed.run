import Foundation
import XCTest

/// How long a test waits. A limit is long because a busy machine can take
/// seconds to draw, and costs nothing on a pass: a wait ends at the first look
/// that finds what it waits for.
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
  /// For a sheet or an alert of iOS's own, such as Apple Health's. Another
  /// program draws it.
  static let system: TimeInterval = 60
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

/// How long a wait rests between two looks. Longer each time, because looking
/// is work for the machine too: a look every tenth of a second is known to have
/// crashed test runs elsewhere (https://eng.wealthfront.com/?p=3423).
struct Pauses: Sequence, IteratorProtocol {
  private var pause: TimeInterval = 0.2

  mutating func next() -> TimeInterval? {
    defer { pause = Swift.min(pause * 1.5, 1) }
    return pause
  }
}

/// Looks at once, then again after each pause, until `isTrue` or the limit is
/// up. The last look is at the limit.
@MainActor
func becomesTrue(within limit: TimeInterval = .change, _ isTrue: () -> Bool) -> Bool {
  let end = Date.now.addingTimeInterval(limit)
  for pause in Pauses() {
    if isTrue() {
      return true
    }
    let left = end.timeIntervalSinceNow
    guard left > 0 else { break }
    RunLoop.current.run(until: .now.addingTimeInterval(min(pause, left)))
  }
  return false
}

/// Whether something is in the same place at two looks in a row. `place` is nil
/// while it is not there.
@MainActor
func comesToRest(within limit: TimeInterval = .change, _ place: () -> CGRect?) -> Bool {
  var last: CGRect?
  return becomesTrue(within: limit) {
    let now = place()
    defer { last = now }
    return now != nil && now == last
  }
}

/// XCTest's own waits, by the same names: in these tests, these are the ones
/// that run. XCTest's rest for a second before their first look, even at what is
/// already there.
@MainActor
extension XCUIElement {
  func waitForExistence(timeout: TimeInterval) -> Bool {
    becomesTrue(within: timeout) { exists }
  }

  func waitForNonExistence(timeout: TimeInterval) -> Bool {
    becomesTrue(within: timeout) { !exists }
  }

  /// What is not there can't be pressed, and has no other value to read.
  func wait<Value: Equatable>(
    for property: KeyPath<XCUIElement, Value>, toEqual value: Value, timeout: TimeInterval
  ) -> Bool {
    let isReadable = property == \XCUIElement.isHittable
    return becomesTrue(within: timeout) { (isReadable || exists) && self[keyPath: property] == value }
  }

  /// Taps this once it has stopped moving. A tap on a sheet that is still
  /// rising lands where the button was.
  func tapAtRest(file: StaticString = #filePath, line: UInt = #line) {
    _ = frameAtRest(file: file, line: line)
    touch("a press on \(self)", file: file, line: line) { tap() }
  }

  /// Goes to a tab, and sees that the bar kept the press. On CI one slid to its
  /// tab and back again (2026-12-30): the simulator had lost the press, which is
  /// the only thing that has it pressed twice. A runner who loses one has found a
  /// fault, and so has the test.
  func choose(file: StaticString = #filePath, line: UInt = #line) {
    tapAtRest(file: file, line: line)
    let isKept = wait(for: \.isSelected, toEqual: true, timeout: .change)
    XCTAssertTrue(isKept, "the bar did not keep the press: \(self)", file: file, line: line)
  }

  /// Where this is once it has stopped moving, to compare with later or to drag
  /// from.
  func frameAtRest(file: StaticString = #filePath, line: UInt = #line) -> CGRect {
    var place: CGRect?
    let isAtRest = comesToRest {
      // One look, where asking `exists` and then `frame` would be two.
      place = try? snapshot().frame
      return place
    }
    XCTAssertTrue(isAtRest, "never at rest: \(self)", file: file, line: line)
    return place ?? .null
  }
}

@MainActor
extension XCUIElement {
  /// Whether this can be pressed for all of `duration`, the end included.
  /// It looks four times a second throughout, with no longer pauses, since it
  /// may be out of reach for only a moment.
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
