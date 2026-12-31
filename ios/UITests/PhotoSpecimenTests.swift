import XCTest

/// Photos on a run's page and over the whole screen (design 413).
final class PhotoSpecimenTests: XCTestCase {
  @MainActor
  func testEachPhotoSaysItsPlaceAndWhetherItLoaded() {
    let page = launchSpecimen("photos", .light)
    XCTAssertTrue(page.button("Photo 1 of 3").waitForExistence(timeout: .change))
    page.app.move("a swipe left") { page.button("Photo 1 of 3").swipeLeft() }
    XCTAssertTrue(page.button("Photo 2 of 3 didn't load").waitForExistence(timeout: .change))
    keepScreenshot(of: page.app, "a photo that did not load")
  }

  @MainActor
  func testASwipeTurnsTheWholePhotosAndCloseEndsThem() {
    let page = launchSpecimen("photos", .light)
    open(page)
    keepScreenshot(of: page.app, "whole photo")
    page.app.move("a swipe left") { page.window.swipeLeft() }
    XCTAssertTrue(page.text("Photo 2 of 3").waitForExistence(timeout: .change))
    page.button("Close").tapAtRest()
    XCTAssertTrue(page.button("Close").waitForNonExistence(timeout: .change))
  }

  @MainActor
  func testATapBesideAWidePhotoOpensTheOneUnderTheFinger() {
    let page = launchSpecimen("photos", .light)
    XCTAssertTrue(page.button("Photo 1 of 3").waitForExistence(timeout: .change))
    page.app.move("a swipe left") { page.button("Photo 1 of 3").swipeLeft() }
    let second = page.button("Photo 2 of 3 didn't load")
    XCTAssertTrue(second.waitForExistence(timeout: .change))
    // The third is drawn, and wider than its place.
    page.app.move("a swipe left") { second.swipeLeft() }
    XCTAssertTrue(page.button("Photo 3 of 3").waitForExistence(timeout: .change))
    page.app.move("a swipe right") { page.button("Photo 3 of 3").swipeRight() }
    touch("a tap beside the photo") {
      second.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    }
    XCTAssertTrue(page.button("Close").waitForExistence(timeout: .change))
    XCTAssertTrue(page.text("Photo 2 of 3").exists, "the one pressed")
  }

  @MainActor
  func testAPullDownClosesUnlessThePhotoIsZoomed() {
    let page = launchSpecimen("photos", .dark)
    open(page)
    // On the photo and not the window, whose top is the header: a finger that
    // starts there is no part of the pinch.
    let photo = page.shownPhoto("Photo 1 of 3")
    XCTAssertTrue(photo.waitForExistence(timeout: .change), "the photo, loaded")
    photo.pinch(to: 3, lasting: 1)
    page.app.move("a swipe down") { page.window.swipeDown() }
    expectToStay(page.button("Close"), "the zoomed photo's Close")
    keepScreenshot(of: page.app, "a zoomed photo, pulled down")
    photo.pinch(to: 0.1, lasting: 1)
    page.app.move("a swipe down") { page.window.swipeDown() }
    XCTAssertTrue(page.button("Close").waitForNonExistence(timeout: .change))
  }

  @MainActor
  private func open(_ page: SpecimenPage) {
    let first = page.button("Photo 1 of 3")
    XCTAssertTrue(first.waitForExistence(timeout: .change))
    first.tapAtRest()
    XCTAssertTrue(page.button("Close").waitForExistence(timeout: .change))
  }
}
