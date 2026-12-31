import DialedDomain
import XCTest

/// Adding a photo to a piece: the menu, "Check the blur" in each of its states,
/// and what comes of sending it (iOS-2 item 10; design 433). The camera and the
/// look for faces are played, since a simulator has no camera.
final class PhotoScreenTests: XCTestCase {
  @MainActor
  func testAFaceIsCoveredAndCanBeUncovered() {
    let page = check(faces: "one")
    expect(page.text(containing: "Auto-blur covered 1 area."), "what was found")
    XCTAssertTrue(page.button("Blur middle").isSelected, "the face's cell")
    keepScreenshot(of: page.app, "check the blur, a face")
    checkScreen(page.app, .addByLink, state: "check-the-blur-a-face")
    page.button("Blur middle").tapAtRest()
    expect(page.text(containing: "Nothing is covered now."), "nothing is left")
    page.button("Blur top-left").tapAtRest()
    expect(page.text(containing: "You covered 1 area. Tap one to undo."), "the cell")
    keepScreenshot(of: page.app, "check the blur, a cell")
    checkScreen(page.app, .addByLink, state: "check-the-blur-a-cell")
  }

  @MainActor
  func testAtTheLargestTextTheCheckStaysInsideItsSquare() {
    let page = check(faces: "none", .light, size: "UICTContentSizeCategoryAccessibilityXXXL")
    let square = page.button("Blur top-left")
    square.tapAtRest()
    XCTAssertTrue(square.wait(for: \.isSelected, toEqual: true, timeout: .change), "the square is on")
    keepScreenshot(of: page.app, "a square that is on, at the largest text")
    XCTAssertTrue(page.isPlain(around: square, margin: 6), "the check has room round it")
  }

  @MainActor
  func testATapOnTheFaceUncoversIt() {
    let page = check(faces: "one")
    expect(page.text(containing: "Auto-blur covered 1 area."), "what was found")
    // The face's middle on the test card, which is 240 by 320.
    let photo = page.image("Outfit photo. Tap a spot to blur it.")
    touch("a tap on the face") {
      photo.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 110.0 / 320)).tap()
    }
    expect(page.text(containing: "Nothing is covered now."), "nothing is left")
  }

  @MainActor
  func testNothingFoundIsNotNobodyThere() {
    let page = check(faces: "none")
    expect(page.text(containing: "Auto-blur found nothing to cover."), "the sentence")
    keepScreenshot(of: page.app, "check the blur, nothing found")
    checkScreen(page.app, .addByLink, state: "check-the-blur-nothing-found")
  }

  @MainActor
  func testAPhoneThatCannotLookSaysSo() {
    let page = check(faces: "unavailable")
    expect(page.text(containing: "Auto-blur couldn't check this photo."), "the sentence")
  }

  @MainActor
  func testWithBlurOffThePhotoStaysInView() {
    let page = check(faces: "one", blur: "off")
    expect(page.text(containing: "Faces won't be blurred."), "the sentence")
    XCTAssertTrue(page.image("Outfit photo.").exists, "it does not say to tap")
    XCTAssertFalse(page.button("Blur middle").exists, "nothing to tap")
    keepScreenshot(of: page.app, "check the blur, off")
    checkScreen(page.app, .addByLink, state: "check-the-blur-off")
  }

  @MainActor
  func testAPhotoThatCannotBePreparedOffersAnother() {
    let page = check(camera: "unreadable", faces: "none")
    expect(page.text(containing: "This photo couldn't be prepared. Pick another photo."), "why")
    XCTAssertFalse(page.button("Use this photo").exists)
    XCTAssertTrue(page.button("Pick another").exists)
    keepScreenshot(of: page.app, "check the blur, failed")
    checkScreen(page.app, .addByLink, state: "check-the-blur-failed")
  }

  @MainActor
  func testCloseAsksOnceTheBlurIsChanged() {
    let page = check(faces: "none")
    let use = page.button("Use this photo")
    page.button("Blur top").tapAtRest()
    page.scrollBackToClose()
    page.closeTopSheet()
    expect(page.heading("Discard this photo?"), "the question")
    keepScreenshot(of: page.app, "check the blur, leaving")
    page.button("Keep editing").tapAtRest()
    XCTAssertNotNil(page.closeOfTheTopSheet(), "it stays")
    page.closeTopSheet()
    page.button("Discard").tapAtRest()
    XCTAssertTrue(use.waitForNonExistence(timeout: .change), "it closes")
    XCTAssertTrue(page.button("Add a photo").exists, "the photo is dropped too")
  }

  @MainActor
  func testCloseAsksNothingWhileTheBlurIsAsItWas() {
    let page = check(faces: "one")
    page.closeTopSheet()
    XCTAssertTrue(page.button("Use this photo").waitForNonExistence(timeout: .change))
    XCTAssertTrue(page.button("Add a photo").exists)
  }

  @MainActor
  func testWithCameraAccessOffTheLibraryIsStillThere() {
    let page = form(camera: "denied")
    takePhoto(page)
    expect(page.heading("Camera access is off"), "the alert")
    XCTAssertTrue(page.button("Open Settings").exists)
    XCTAssertTrue(page.button("Choose from Library").exists)
    keepScreenshot(of: page.app, "camera access off")
    page.scrollTheAlert(to: "Cancel")
    page.button("Cancel").tapAtRest()
    XCTAssertTrue(page.heading("Camera access is off").waitForNonExistence(timeout: .change))
  }

  @MainActor
  func testAUsedPhotoShowsOnTheFormAndComesOff() {
    let page = check(faces: "none")
    page.button("Use this photo").tapAtRest()
    expect(page.button("Replace"), "the photo's own buttons")
    page.button("Remove").tapAtRest()
    expect(page.button("Add a photo"), "none again")
  }

  @MainActor
  func testAPhotoThatDidNotGoUpLeavesThePieceSaved() {
    let page = check(in: "photoOffline", faces: "none")
    page.button("Use this photo").tapAtRest()
    expect(page.button("Replace"), "the photo on the form")
    page.button("Add to closet").tapAtRest()
    expect(page.text(containing: "Garment saved, photo didn't."), "what happened")
    XCTAssertTrue(page.text(containing: "Your connection dropped.").exists, "why")
    XCTAssertTrue(page.button("Try again").exists)
    XCTAssertTrue(page.button("Add to closet").waitForNonExistence(timeout: .change), "it is not added twice")
    keepScreenshot(of: page.app, "photo owed")
    checkScreen(page.app, .addByLink, state: "photo-owed")
    page.button("Done").tapAtRest()
    XCTAssertTrue(page.screen("addByLink").waitForNonExistence(timeout: .change), "it closes")
  }

  @MainActor
  func testASessionThatEndsAsThePhotoIsSentLosesNone() {
    let page = check(in: "photoSessionEnds", faces: "none")
    page.button("Use this photo").tapAtRest()
    expect(page.button("Replace"), "the photo on the form")
    page.button("Add to closet").tapAtRest()
    expect(page.screen("logInAgain"), "log in, over the form")
    keepScreenshot(of: page.app, "photo, signed out")
    page.secureField("Password").tapAtRest()
    page.app.typeText("password")
    page.button("Log in").tapAtRest()
    page.refuseTheOfferToSave()
    XCTAssertTrue(page.screen("addByLink").waitForNonExistence(timeout: .change), "the photo went too")
    expect(page.screen("closet"), "the closet")
  }

  @MainActor
  func testWhileThePhotoIsSentItStaysAndCloseAsksNothing() {
    // Still, so that the audit reads the button's brackets at their full strength
    // and never halfway through a breath.
    let page = check(in: "photoSending", faces: "none", arguments: ["-reduceMotion"])
    page.button("Use this photo").tapAtRest()
    expect(page.button("Replace"), "the photo on the form")
    page.button("Add to closet").tapAtRest()
    XCTAssertTrue(page.button("Replace").waitForNonExistence(timeout: .change), "it cannot be replaced")
    XCTAssertTrue(page.button("Remove").waitForNonExistence(timeout: .change), "or taken off")
    XCTAssertFalse(page.button("Add a photo").exists)
    XCTAssertTrue(page.image("Photo 1 of 1").exists, "it is still shown")
    keepScreenshot(of: page.app, "photo being sent")
    checkScreen(page.app, .addByLink, state: "photo-being-sent")
    page.button("Close").tapAtRest()
    XCTAssertTrue(page.screen("addByLink").waitForNonExistence(timeout: .change), "the piece is saved")
  }

  @MainActor
  func testAtTheDaysLimitThereIsNothingToTryAgain() {
    let page = check(in: "photoDayLimit", faces: "none")
    page.button("Use this photo").tapAtRest()
    expect(page.button("Replace"), "the photo on the form")
    page.button("Add to closet").tapAtRest()
    expect(page.text(containing: "That's 50 photos today."), "why")
    XCTAssertFalse(page.button("Try again").exists)
    XCTAssertFalse(page.text(containing: "Try again?").exists, "nothing would come of it")
    XCTAssertFalse(page.button("Pick another").exists, "none can go up today")
    XCTAssertTrue(page.button("Done").exists)
  }

  @MainActor
  func testAtTheLargestTextInDark() {
    let page = check(
      faces: "one", .dark, size: "UICTContentSizeCategoryAccessibilityXXXL"
    )
    expect(page.text(containing: "Auto-blur covered 1 area."), "what was found")
    keepScreenshot(of: page.app, "check the blur, largest text")
  }

  /// The form of Add a piece, with its photo in reach.
  @MainActor
  private func form(
    in scenario: String = "closetFull", camera: String = "photo", faces: String = "none",
    blur: String = "on", _ theme: XCUIDevice.Appearance? = nil,
    size: String? = nil, arguments: [String] = []
  ) -> AppPage {
    let page = launchStubbed(
      scenario, on: "closet", theme, size: size,
      arguments: ["-FakeCamera", camera, "-FakeFaces", faces, "-dialed.blurFaces", blur] + arguments
    )
    page.button("Add a piece").tapAtRest()
    page.field("Paste a product link").tapAtRest()
    page.app.typeText("janji.com/rover")
    page.button("Continue").tapAtRest()
    expect(page.button("Add a photo"), "the form")
    return page
  }

  /// "Check the blur", over the form.
  @MainActor
  private func check(
    in scenario: String = "closetFull", camera: String = "photo", faces: String,
    blur: String = "on", _ theme: XCUIDevice.Appearance? = nil,
    size: String? = nil, arguments: [String] = []
  ) -> AppPage {
    let page = form(
      in: scenario, camera: camera, faces: faces, blur: blur, theme, size: size, arguments: arguments
    )
    takePhoto(page)
    expect(page.heading("Check the blur"), "the sheet")
    XCTAssertNotNil(page.closeOfTheTopSheet(), "the sheet, in view")
    return page
  }

  @MainActor
  private func takePhoto(_ page: AppPage) {
    page.button("Add a photo").tapAtRest()
    expect(page.button("Take Photo"), "the menu")
    page.button("Take Photo").tapAtRest()
  }
}
