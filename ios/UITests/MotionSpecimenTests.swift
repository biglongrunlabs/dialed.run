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

  /// A button's brackets come with its working label, so they start to breathe
  /// when that does.
  @MainActor
  func testAWorkingButtonsBracketsBreatheUnlessTheRunAsksForReduceMotion() {
    let moving = workingButton([])
    XCTAssertTrue(isSeenToMove(moving, after: .hold, lookingFor: .change), "the brackets breathe")
    let still = workingButton(["-reduceMotion"])
    XCTAssertFalse(isSeenToMove(still, after: .hold, lookingFor: .hold), "the brackets are still")
  }

  /// The form's button once it was pressed, over an answer that never comes.
  @MainActor
  private func workingButton(_ arguments: [String]) -> XCUIElement {
    let page = launchSpecimen("form", .light, arguments: arguments)
    page.button("Held").tapAtRest()
    page.button("Save").tapAtRest()
    let button = page.button("Saving")
    XCTAssertTrue(button.waitForExistence(timeout: .change), "the button works")
    return button
  }

  /// Whether two shots of an element differ. It looks for `duration`, two
  /// breaths or more, and takes ten shots however long they take: on a slow
  /// machine one can outlast the time, and one shot alone never differs. What
  /// moves in the first `rest` is not looked at: a pressed button fades back.
  @MainActor
  private func isSeenToMove(
    _ element: XCUIElement, after rest: TimeInterval = 0, lookingFor duration: TimeInterval
  ) -> Bool {
    let start = Date.now.addingTimeInterval(rest)
    var first = element.screenshot().pngRepresentation
    while Date.now < start {
      first = element.screenshot().pngRepresentation
    }
    let end = Date.now.addingTimeInterval(duration)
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
