import DialedDomain
import XCTest

/// Logging a run: how far, the kit, the verdict and Noted (design 432).
final class LogScreenTests: XCTestCase {
  @MainActor
  func testARunWithNoDistanceIsAskedForItFirst() {
    let page = launchStubbed("logNoDistance", on: "runDistance")
    page.button("Next").tapAtRest()
    expect(page.text(containing: "How far did you go?"), "the ask")
    keepScreenshot(of: page.app, "how far")
    page.field("Distance (mi)").tapAtRest()
    page.field("Distance (mi)").typeText("6.2")
    // At the largest text the keyboard is over Next.
    page.button("Done").tapAtRest()
    page.button("Next").tapAtRest()
    expect(page.screen("attachKit"), "the kit")
    expect(page.button("That's it"), "the suggestion")
  }

  @MainActor
  func testTheSuggestionGoesToTheVerdictAndNoted() {
    let page = launchStubbed("logKit", on: "attachKit")
    expect(page.button("That's it"), "the suggestion")
    keepScreenshot(of: page.app, "kit")
    page.button("That's it").tapAtRest()
    expect(page.screen("verdict"), "the verdict")
    page.button("Log it").tapAtRest()
    expect(page.text(containing: "Say how the kit felt."), "the ask")
    page.button("A bit cold").tapAtRest()
    expect(page.toggle("Power Gloves not enough"), "the piece that is usually off")
    keepScreenshot(of: page.app, "verdict")
    page.button("Log it").tapAtRest()
    expect(page.text(containing: "is now on 9 of 10 runs"), "Noted")
    keepScreenshot(of: page.app, "noted")
    page.button("Done").tapAtRest()
    expect(page.screen("feed"), "the tab under it")
  }

  @MainActor
  func testPiecesArePickedAndNextNeedsOne() {
    let page = launchStubbed("logKitNoSuggestion", on: "attachKit")
    expect(page.text(containing: "No usual kit"), "why there is no suggestion")
    page.button("Next — did it work?").tapAtRest()
    expect(page.text(containing: "Pick at least one piece."), "the ask")
    page.toggle("Janji Rover Half-zip").tapAtRest()
    expect(page.text(containing: "1 piece"), "the count")
    keepScreenshot(of: page.app, "kit, picked")
    page.button("Close").tapAtRest()
    expect(page.button("Discard"), "the question")
    page.button("Keep editing").tapAtRest()
    page.button("All Tops").tapAtRest()
    expect(page.screen("kitCategory"), "the whole group")
    keepScreenshot(of: page.app, "a category")
  }

  /// Shoes, hands and socks can only be picked on a page pushed over the kit.
  @MainActor
  func testAPiecePickedInACategoryIsStillPickedAfterBack() {
    let page = launchStubbed("logKitNoSuggestion", on: "attachKit")
    page.toggle("Janji Rover Half-zip").tapAtRest()
    expect(page.text(containing: "1 piece"), "the first pick")
    page.button("Shoes, 1").tapAtRest()
    expect(page.screen("kitCategory"), "the shoes")
    page.toggle("Nike Pegasus 41").tapAtRest()
    page.back.tapAtRest()
    expect(page.button("Shoes, 1 picked"), "the shoes, picked")
    expect(page.text(containing: "2 pieces"), "both picks")
  }

  @MainActor
  func testWhileTheWeatherIsOnItsWayTheClosetIsThere() {
    let page = launchStubbed("logKitWaitingForWeather", on: "attachKit")
    expect(page.text(containing: "Suggestion comes with the weather"), "the wait")
    expect(page.toggle("Janji Rover Half-zip"), "a piece")
    keepScreenshot(of: page.app, "kit, no weather yet")
  }

  @MainActor
  func testAnEmptyClosetOffersAPiece() {
    let page = launchStubbed("logEmptyCloset", on: "attachKit")
    expect(page.button("Add a piece, opens the web"), "Add a piece")
    keepScreenshot(of: page.app, "kit, empty closet")
  }

  @MainActor
  func testAKitThatWouldNotSendKeepsThePicks() {
    let page = launchStubbed("logSavesOffline", on: "attachKit")
    expect(page.button("Change"), "the suggestion")
    page.button("Change").tapAtRest()
    page.button("Next — did it work?").tapAtRest()
    expect(page.text(containing: "Your connection dropped."), "the reason")
    expect(page.button("Try again"), "the retry")
    expect(page.text(containing: "It may have saved"), "what is not known")
    expect(page.text(containing: "3 pieces"), "the picks")
    keepScreenshot(of: page.app, "kit, not sent")
    page.button("Private").tapAtRest()
    page.button("Close").tapAtRest()
    expect(page.text(containing: "This may already be saved."), "the question")
    expect(page.text(containing: "change it to Private when"), "what happens after")
  }

  /// "That's it" is at the top, and what is said of it at the foot.
  @MainActor
  func testWhatStoppedTheKitIsScrolledIntoView() {
    let page = launchStubbed("logSavesOffline", on: "attachKit")
    page.button("That's it").tapAtRest()
    XCTAssertTrue(
      page.text(containing: "Your connection dropped.").wait(for: \.isHittable, toEqual: true, timeout: .change),
      "the reason, in view"
    )
    keepScreenshot(of: page.app, "kit, not sent from the suggestion")
  }

  @MainActor
  func testWhoSeesTheRunIsChosenBeforeTheKitIsSent() {
    let page = launchStubbed("logKit", on: "attachKit")
    expect(page.text(containing: "Runners signed in to dialed.run."), "the default")
    let choice = page.button("Private")
    expect(choice, "the choice")
    XCTAssertLessThan(choice.frame.maxY, page.button("That's it").frame.minY)
    choice.tapAtRest()
    expect(page.text(containing: "Only you."), "what it means")
    XCTAssertTrue(choice.isSelected, "the one picked")
    keepScreenshot(of: page.app, "kit, private")
  }

  @MainActor
  func testARunnerWithNoConfirmedEmailSendsAPrivateKit() {
    let page = launchStubbed("logKitUnconfirmed", on: "attachKit")
    expect(page.text(containing: "This run saves private."), "why it is private")
    expect(page.button("Confirm your email, opens the web"), "the way to share")
    keepScreenshot(of: page.app, "kit, unconfirmed")
  }

  @MainActor
  func testARunThatWillNotOpenSaysWhy() {
    let offline = launchStubbed("logOffline", on: "attachKit")
    expect(offline.text(containing: "Your connection dropped."), "the reason")
    expect(offline.button("Try again"), "the retry")
    keepScreenshot(of: offline.app, "run, offline")
    let refused = launchStubbed("logRefused", on: "attachKit")
    expect(refused.text(containing: "This run can't be logged."), "the reason")
    refused.button("Done").tapAtRest()
    expect(refused.screen("feed"), "the tab under it")
  }

  @MainActor
  func testARunnerWithNoConfirmedEmailSavesPrivate() {
    let page = launchStubbed("logVerdictUnconfirmed", on: "verdict")
    expect(page.text(containing: "This run saves private."), "why it is private")
    expect(page.button("Confirm your email, opens the web"), "the way to share")
    keepScreenshot(of: page.app, "verdict, unconfirmed")
  }

  @MainActor
  func testEachPieceAndTagCanBeMarked() {
    let page = launchStubbed("logVerdict", on: "verdict")
    page.button("Anything specific?").tapAtRest()
    expect(page.screen("specifics"), "the page")
    page.toggle("chafed").tapAtRest()
    keepScreenshot(of: page.app, "specifics")
  }

  @MainActor
  func testWhatWasMarkedIsStillThereAfterBack() {
    let page = launchStubbed("logVerdict", on: "verdict")
    page.button("A bit cold").tapAtRest()
    page.button("Anything specific?").tapAtRest()
    expect(page.screen("specifics"), "the page")
    page.toggle("chafed").tapAtRest()
    page.back.tapAtRest()
    expect(page.button("Log it"), "the verdict")
    XCTAssertTrue(page.button("A bit cold").isSelected, "the verdict that was picked")
    XCTAssertEqual(page.toggle("chafed").value as? String, "1", "the tag that was marked")
  }

  @MainActor
  func testAtTheLargestTextTheVerdictsAreRows() {
    let page = launchStubbed(
      "logVerdict", on: "verdict", .dark, size: "UICTContentSizeCategoryAccessibilityXXXL"
    )
    let cold = page.button("Way cold")
    expect(cold, "the first verdict")
    XCTAssertGreaterThan(cold.frame.width, page.app.frame.width * 0.75)
    keepScreenshot(of: page.app, "verdict, rows")
  }

  /// Five boxes at the normal size, and rows as soon as one would break a word.
  @MainActor
  func testTheVerdictsAreRowsWhereAWordWouldNotFit() {
    for (size, areRows) in [("L", false), ("XXXL", true)] {
      let page = launchStubbed("logVerdict", on: "verdict", size: "UICTContentSizeCategory\(size)")
      let cold = page.button("Way cold")
      let warm = page.button("Way warm")
      expect(cold, "the first verdict")
      expect(warm, "the last verdict")
      XCTAssertEqual(warm.frame.minY > cold.frame.maxY, areRows, size)
      XCTAssertEqual(warm.frame.minX == cold.frame.minX, areRows, size)
    }
  }

  /// At each size where they are boxes side by side, not picked and picked.
  @MainActor
  func testNoVerdictIsCutOff() throws {
    for size in ["XS", "S", "M", "L"] {
      let page = launchStubbed("logVerdict", on: "verdict", size: "UICTContentSizeCategory\(size)")
      expect(page.button("A bit cold"), "the verdicts")
      try checkTheVerdictsAreWhole(on: page, "\(size), none picked")
      page.button("A bit cold").tapAtRest()
      XCTAssertTrue(page.button("A bit cold").wait(for: \.isSelected, toEqual: true, timeout: .change))
      try checkTheVerdictsAreWhole(on: page, "\(size), one picked")
    }
  }

  @MainActor
  private func checkTheVerdictsAreWhole(on page: AppPage, _ state: String) throws {
    let verdicts = ["Way cold", "A bit cold", "Dialed", "A bit warm", "Way warm"]
    let frames = verdicts.map { page.button($0).frameAtRest() }
    XCTAssertEqual(Set(frames.map(\.minY)).count, 1, "\(state): the verdicts are not side by side")
    let picture = page.app.screenshot().image
    for (verdict, frame) in zip(verdicts, frames) {
      // Inside the box's edge and its brackets.
      let lines = try XCTUnwrap(DrawnLines(picture, in: frame.insetBy(dx: 10, dy: 6)), "\(state): \(verdict)")
      let whole = verdict.contains(" ") ? [false, false] : [false]
      XCTAssertEqual(lines.areCut, whole, "\(state): \(verdict)")
    }
  }
}

// MARK: Photos (iOS-2 item 10)

@MainActor
extension LogScreenTests {
  func testPhotosAreHeldUpToFourAndSeenWhole() {
    let page = kitWithAPhoto(in: "logKit")
    expect(page.text(containing: "Photos, 1 of 4"), "the count")
    for count in 2 ... 4 {
      takeAPhoto(page)
      expect(page.button("Photo \(count) of \(count)"), "photo \(count)")
    }
    XCTAssertTrue(page.button("Add photo").waitForNonExistence(timeout: .change), "there is room for no more")
    keepScreenshot(of: page.app, "kit, four photos")
    page.button("Photo 2 of 4").tapAtRest()
    expect(page.button("Remove"), "the way to take it off")
    // The second tap comes while the photo closes, and is for no other photo.
    page.button("Remove").doubleTap()
    expect(page.button("Photo 3 of 3"), "one fewer")
    expect(page.button("Add photo"), "room for another")
    page.button("Close").tapAtRest()
    expect(page.text(containing: "Discard your photos?"), "the question")
  }

  func testAPhotoThatDoesNotGoLosesNoKit() {
    let page = kitWithAPhoto(in: "logPhotoOffline")
    page.button("That's it").tapAtRest()
    XCTAssertTrue(
      page.text(containing: "The photo didn't upload. Your kit is attached")
        .wait(for: \.isHittable, toEqual: true, timeout: .change),
      "what happened, in view"
    )
    XCTAssertFalse(page.text(containing: "Nothing attached").exists, "the kit is on")
    // At the largest text each has a row of its own.
    if !RunOptions.current.isLargest {
      XCTAssertEqual(
        page.button("Photo 1 of 1").frame.minY, page.button("Add photo").frame.minY, accuracy: 1,
        "the photo and the way to add one are in line"
      )
    }
    keepScreenshot(of: page.app, "kit, its photo not sent")
    page.goToTheTop(of: .attachKit)
    checkScreen(page.app, .attachKit, state: "photo-not-sent")
    page.button("Photo 1 of 1").tapAtRest()
    page.button("Remove").tapAtRest()
    expect(page.text(containing: "Photos, 0 of 4"), "none is left")
    page.button("Next — did it work?").tapAtRest()
    expect(page.screen("verdict"), "the verdict, without the photo")
  }

  func testAPhotoOpensAgainOnceItIsNotBeingSent() {
    let page = kitWithAPhoto(in: "logPhotoOfflineLate")
    let photo = page.button("Photo 1 of 1")
    page.button("That's it").tapAtRest()
    // VoiceOver says that it is dimmed.
    XCTAssertTrue(photo.wait(for: \.isEnabled, toEqual: false, timeout: .change), "while it is sent")
    XCTAssertTrue(photo.wait(for: \.isEnabled, toEqual: true, timeout: .serverWork), "once it did not go")
    photo.tapAtRest()
    expect(page.button("Remove"), "the photo, whole")
  }

  func testAnotherAudienceOnAKitThatIsOnIsAskedAboutEachTime() {
    let page = kitWithAPhoto(in: "logPhotoOffline")
    page.button("That's it").tapAtRest()
    expect(page.text(containing: "The photo didn't upload."), "what happened")
    page.button("Photo 1 of 1").tapAtRest()
    page.button("Remove").tapAtRest()
    page.goToTheTop(of: .attachKit)
    page.button("Private").tapAtRest()
    for _ in 1 ... 2 {
      page.button("Close").tapAtRest()
      expect(page.text(containing: "Discard your picks?"), "the question")
      page.button("Keep editing").tapAtRest()
      XCTAssertTrue(
        page.text(containing: "Discard your picks?").waitForNonExistence(timeout: .change), "answered"
      )
    }
  }

  func testWhatTheAppHasToShowComesOverAnOpenPhoto() {
    let page = kitWithAPhoto(in: "logPhotoNewTerms", website: "http://localhost:9")
    page.button("That's it").tapAtRest()
    expect(page.text(containing: "The photo didn't upload."), "what happened")
    page.button("Photo 1 of 1").tapAtRest()
    expect(page.button("Remove"), "the photo, whole")
    XCUIDevice.shared.press(.home)
    XCTAssertTrue(page.app.wait(for: .runningBackground, timeout: .homeScreen), "in the background")
    page.app.activate()
    expect(page.heading("Our terms changed"), "the terms, over the photo")
    page.button("Read the terms, opens the web").tapAtRest()
    page.closeTheWebsite(until: page.heading("Our terms changed"))
    expect(page.button("Remove"), "the photo is back")
  }

  func testAPhotoTheServerWillNotHaveSaysWhyAndHowToGoOn() {
    let page = kitWithAPhoto(in: "logPhotoTooBig")
    page.button("That's it").tapAtRest()
    expect(page.text(containing: "That photo is over 10 MB."), "why")
    expect(page.text(containing: "remove any photo still here and press Next."), "how to go on")
  }

  func testPhotosAtTheLargestText() {
    let page = kitWithAPhoto(in: "logKit", size: "UICTContentSizeCategoryAccessibilityXXXL")
    keepScreenshot(of: page.app, "kit, a photo, largest text")
  }

  /// The kit's screen, with one photo from the camera on it.
  private func kitWithAPhoto(
    in scenario: String, size: String? = nil, website: String? = nil
  ) -> AppPage {
    let page = launchStubbed(
      scenario, on: "attachKit", size: size, website: website,
      arguments: ["-FakeCamera", "photo", "-FakeFaces", "none", "-dialed.blurFaces", "on"]
    )
    takeAPhoto(page)
    expect(page.button("Photo 1 of 1"), "the photo")
    return page
  }

  private func takeAPhoto(_ page: AppPage) {
    page.button("Add photo").tapAtRest()
    page.button("Take Photo").tapAtRest()
    page.button("Use this photo").tapAtRest()
    XCTAssertTrue(page.button("Use this photo").waitForNonExistence(timeout: .change), "the check is over")
  }
}
