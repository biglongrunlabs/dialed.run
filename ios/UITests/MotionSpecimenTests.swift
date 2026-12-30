import XCTest

/// What moves ends where it should (DES-09). The times and curves are
/// `MotionTests`, on macOS.
final class MotionSpecimenTests: XCTestCase {
  @MainActor
  func testAnElementArrivesAndLeavesAndAListFindsItsOrder() {
    let page = launchSpecimen("motion", .light)
    let arrival = page.text("arrival")
    let base = page.text("base"), shell = page.text("shell")
    XCTAssertFalse(arrival.exists)
    XCTAssertLessThan(base.frame.minY, shell.frame.minY)
    page.button("Play").tapAtRest()
    XCTAssertTrue(arrival.waitForExistence(timeout: .change))
    XCTAssertTrue(becomesTrue { base.frame.minY > shell.frame.minY })
    page.button("Play").tapAtRest()
    XCTAssertTrue(arrival.waitForNonExistence(timeout: .change))
    XCTAssertTrue(becomesTrue { base.frame.minY < shell.frame.minY })
  }

  /// The first half shows that the shots can tell a breath from stillness.
  @MainActor
  func testBracketsBreatheUnlessTheRunAsksForReduceMotion() {
    let moving = launchSpecimen("motion", .light)
    XCTAssertTrue(isSeenToMove(moving.text("[ ]"), lookingFor: .change), "the brackets breathe")
    let still = launchSpecimen("motion", .light, arguments: ["-reduceMotion"])
    XCTAssertFalse(isSeenToMove(still.text("[ ]"), lookingFor: .hold), "the brackets are still")
  }

  /// Whether two shots of an element differ. It looks for `duration`, two
  /// breaths or more, and takes ten shots however long they take: on a slow
  /// machine one can outlast the time, and one shot alone never differs.
  @MainActor
  private func isSeenToMove(_ element: XCUIElement, lookingFor duration: TimeInterval) -> Bool {
    let end = Date.now.addingTimeInterval(duration)
    let first = element.screenshot().pngRepresentation
    var shots = 1
    while shots < 10 || Date.now < end {
      if element.screenshot().pngRepresentation != first {
        return true
      }
      shots += 1
    }
    return false
  }
}
