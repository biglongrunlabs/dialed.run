import XCTest

/// How the tests wait, over answers made up here; the app is not launched.
@MainActor
final class HarnessWaitTests: XCTestCase {
  func testWhatIsThereAlreadyIsSeenAtOnce() {
    XCTAssertTrue(becomesTrue(within: 0) { true })
  }

  func testWhatComesLateIsSeen() {
    var looks = 0
    let hasCome = becomesTrue(within: .change) {
      looks += 1
      return looks == 3
    }
    XCTAssertTrue(hasCome)
    XCTAssertEqual(looks, 3)
  }

  func testWhatNeverComesIsWaitedForToTheEnd() {
    let limit: TimeInterval = 1
    let start = Date.now
    var last = start
    let hasCome = becomesTrue(within: limit) {
      last = .now
      return false
    }
    XCTAssertFalse(hasCome)
    XCTAssertGreaterThanOrEqual(last.timeIntervalSince(start), limit, "the last look")
  }

  func testEachPauseIsLongerUpToASecond() {
    let pauses = Pauses().prefix(6).map { ($0 * 1000).rounded() }
    XCTAssertEqual(pauses, [200, 300, 450, 675, 1000, 1000])
  }

  func testWhatMovesIsWaitedForUntilItStops() {
    var rising: [CGFloat] = [800, 600, 450, 400, 400, 400]
    var looks = 0
    let isAtRest = comesToRest {
      looks += 1
      return CGRect(x: 0, y: rising.removeFirst(), width: 100, height: 44)
    }
    XCTAssertTrue(isAtRest)
    XCTAssertEqual(looks, 5)
  }

  func testWhatNeverStopsIsNotAtRest() {
    var top: CGFloat = 0
    let isAtRest = comesToRest(within: .look) {
      top += 1
      return CGRect(x: 0, y: top, width: 100, height: 44)
    }
    XCTAssertFalse(isAtRest)
  }

  func testWhatIsNotThereIsNotAtRest() {
    XCTAssertFalse(comesToRest(within: .look) { nil })
  }
}
