import XCTest

/// How each sheet opens, closes and asks (DES-13).
final class SheetSpecimenTests: XCTestCase {
  @MainActor
  func testASheetClosesByItsButtonAndByASwipe() {
    let page = launchSheets()
    page.open("Fitted")
    page.button("Close").tapAtRest()
    XCTAssertTrue(page.button("Close").waitForNonExistence(timeout: .change))
    page.open("Fitted")
    page.swipeSheetAway("Fitted")
    XCTAssertTrue(page.button("Close").waitForNonExistence(timeout: .change))
  }

  @MainActor
  func testAFullSheetIsInViewWhenWhatItHoldsGrows() {
    let page = launchSheets()
    page.open("Full")
    XCTAssertGreaterThan(page.sheet.frame.height, page.window.frame.height * 0.8)
    keepScreenshot(of: page.app, "sheets full")
    page.button("Close").tapAtRest()
    XCTAssertTrue(page.button("Close").waitForNonExistence(timeout: .change))
  }

  @MainActor
  func testAWaitingSheetStays() {
    let page = launchSheets()
    page.open("Waiting")
    page.button("Close").tapAtRest()
    page.swipeSheetAway("Waiting")
    XCTAssertTrue(page.button("Close").isHittable)
  }

  @MainActor
  func testCloseAsksBeforeWhatWasTypedIsLost() {
    let page = launchSheets()
    page.open("Typed")
    page.button("Close").tapAtRest()
    XCTAssertTrue(page.text("Discard what you typed?").waitForExistence(timeout: .change))
    keepScreenshot(of: page.app, "sheets asking after Close")
    page.button("Keep editing").tapAtRest()
    XCTAssertTrue(page.button("Keep editing").waitForNonExistence(timeout: .change))
    page.button("Close").tapAtRest()
    page.button("Discard").tapAtRest()
    XCTAssertTrue(page.button("Close").waitForNonExistence(timeout: .change))
  }

  @MainActor
  func testAFlickAsksBeforeWhatWasTypedIsLost() {
    let page = launchSheets()
    page.open("Typed")
    page.swipeSheetAway("Typed", XCUIGestureVelocity(2000))
    XCTAssertTrue(page.text("Discard what you typed?").waitForExistence(timeout: .change))
    keepScreenshot(of: page.app, "sheets asking after a flick")
    page.button("Keep editing").tapAtRest()
    XCTAssertTrue(page.button("Keep editing").waitForNonExistence(timeout: .change))
    XCTAssertTrue(page.button("Close").isHittable)
  }

  @MainActor
  func testASlowDragAsksBeforeWhatWasTypedIsLost() {
    let page = launchSheets()
    page.open("Typed")
    page.swipeSheetAway("Typed")
    XCTAssertTrue(page.text("Discard what you typed?").waitForExistence(timeout: .change))
  }

  /// A swipe that is asked about must not stop SwiftUI hearing of later ones.
  @MainActor
  func testASheetStillOpensAndClosesAfterOneThatAsked() {
    let page = launchSheets()
    page.open("Typed")
    page.swipeSheetAway("Typed", XCUIGestureVelocity(2000))
    XCTAssertTrue(page.button("Discard").waitForExistence(timeout: .change))
    page.button("Discard").tapAtRest()
    XCTAssertTrue(page.button("Close").waitForNonExistence(timeout: .change))
    page.open("Fitted")
    page.swipeSheetAway("Fitted")
    XCTAssertTrue(page.button("Close").waitForNonExistence(timeout: .change))
    page.open("Resizable")
    XCTAssertTrue(page.button("Close").isHittable)
  }

  @MainActor
  func testASheetWithItsOwnWayOutHasNoClose() {
    let page = launchSheets()
    page.open("Own buttons")
    XCTAssertFalse(page.button("Close").exists)
    page.swipeSheetAway("Own buttons")
    XCTAssertTrue(page.text("What the sheet holds.").isHittable)
  }

  @MainActor
  func testAConfirmKeepsItsFailureAndItsRetry() {
    let page = launchSheets()
    page.button("Confirm").tapAtRest()
    XCTAssertTrue(page.button("Keep it").waitForExistence(timeout: .change))
    page.button("Discard").tapAtRest()
    XCTAssertTrue(page.text("You are offline.").waitForExistence(timeout: .change))
    keepScreenshot(of: page.app, "sheets confirm failed")
    page.button("Try again").tapAtRest()
    XCTAssertTrue(page.button("Keep it").waitForNonExistence(timeout: .change))
  }

  @MainActor
  func testAPermanentConfirmCanBeLeft() {
    let page = launchSheets()
    page.button("Permanent").tapAtRest()
    XCTAssertTrue(page.button("Keep it").waitForExistence(timeout: .change))
    keepScreenshot(of: page.app, "sheets permanent")
    page.button("Keep it").tapAtRest()
    XCTAssertTrue(page.button("Keep it").waitForNonExistence(timeout: .change))
  }

  @MainActor
  func testAReceiptTakesTheSheetsPlace() {
    let page = launchSheets()
    page.open("Receipt")
    page.button("Send").tapAtRest()
    XCTAssertTrue(page.text("Thanks for telling us.").waitForExistence(timeout: .change))
    page.button("Done").tapAtRest()
    XCTAssertTrue(page.button("Done").waitForNonExistence(timeout: .change))
  }

  @MainActor
  func testAPrimerHasOneWayOn() {
    let page = launchSheets()
    page.button("Primer").tapAtRest()
    XCTAssertTrue(page.button("Continue").waitForExistence(timeout: .change))
    XCTAssertFalse(page.button("Close").exists)
    page.button("Continue").tapAtRest()
    XCTAssertTrue(page.button("Continue").waitForNonExistence(timeout: .change))
  }

  @MainActor
  private func launchSheets() -> SpecimenPage {
    let app = XCUIApplication()
    app.launchEnvironment["DIALED_SPECIMEN"] = "sheets"
    let page = SpecimenPage(app: app)
    launch(app, until: page.button("Fitted"), "sheets")
    keepScreenshot(of: app, "sheets")
    return page
  }
}
