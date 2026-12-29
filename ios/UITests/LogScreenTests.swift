import XCTest

/// Logging a run: how far, the kit, the verdict and Noted (design 432).
final class LogScreenTests: XCTestCase {
  @MainActor
  func testARunWithNoDistanceIsAskedForItFirst() {
    let page = launchStubbed("logNoDistance", on: "runDistance")
    page.button("Next").tap()
    expect(page.text(containing: "How far did you go?"), "the ask")
    keepScreenshot(of: page.app, "how far")
    page.field("Distance (mi)").tap()
    page.field("Distance (mi)").typeText("6.2")
    page.button("Next").tap()
    expect(page.screen("attachKit"), "the kit")
    expect(page.button("That's it"), "the suggestion")
  }

  @MainActor
  func testTheSuggestionGoesToTheVerdictAndNoted() {
    let page = launchStubbed("logKit", on: "attachKit")
    expect(page.button("That's it"), "the suggestion")
    keepScreenshot(of: page.app, "kit")
    page.button("That's it").tap()
    expect(page.screen("verdict"), "the verdict")
    page.button("Log it").tap()
    expect(page.text(containing: "Say how the kit felt."), "the ask")
    page.button("A bit cold").tap()
    expect(page.toggle("Power Gloves not enough"), "the piece that is usually off")
    keepScreenshot(of: page.app, "verdict")
    page.button("Log it").tap()
    expect(page.text(containing: "is now on 9 of 10 runs"), "Noted")
    keepScreenshot(of: page.app, "noted")
    page.button("Done").tap()
    expect(page.screen("closet"), "where it came from")
  }

  @MainActor
  func testPiecesArePickedAndNextNeedsOne() {
    let page = launchStubbed("logKitNoSuggestion", on: "attachKit")
    expect(page.text(containing: "No usual kit"), "why there is no suggestion")
    page.button("Next — did it work?").tap()
    expect(page.text(containing: "Pick at least one piece."), "the ask")
    page.toggle("Janji Rover Half-zip").tap()
    expect(page.text(containing: "1 piece"), "the count")
    keepScreenshot(of: page.app, "kit, picked")
    page.button("Close").tap()
    expect(page.button("Discard"), "the question")
    page.button("Keep editing").tap()
    page.button("All Tops").tap()
    expect(page.screen("kitCategory"), "the whole group")
    keepScreenshot(of: page.app, "a category")
  }

  /// Shoes, hands and socks can only be picked on a page pushed over the kit.
  @MainActor
  func testAPiecePickedInACategoryIsStillPickedAfterBack() {
    let page = launchStubbed("logKitNoSuggestion", on: "attachKit")
    page.toggle("Janji Rover Half-zip").tap()
    expect(page.text(containing: "1 piece"), "the first pick")
    page.button("Shoes, 1").tap()
    expect(page.screen("kitCategory"), "the shoes")
    page.toggle("Nike Pegasus 41").tap()
    page.back.tap()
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
    page.button("Change").tap()
    page.button("Next — did it work?").tap()
    expect(page.text(containing: "Your connection dropped."), "the reason")
    expect(page.button("Try again"), "the retry")
    expect(page.text(containing: "It may have saved"), "what is not known")
    expect(page.text(containing: "3 pieces"), "the picks")
    keepScreenshot(of: page.app, "kit, not sent")
    page.button("Private").tap()
    page.button("Close").tap()
    expect(page.text(containing: "This may already be saved."), "the question")
    expect(page.text(containing: "change it to Private when"), "what happens after")
  }

  @MainActor
  func testWhoSeesTheRunIsChosenBeforeTheKitIsSent() {
    let page = launchStubbed("logKit", on: "attachKit")
    expect(page.text(containing: "Runners signed in to dialed.run."), "the default")
    let choice = page.button("Private")
    expect(choice, "the choice")
    XCTAssertLessThan(choice.frame.maxY, page.button("That's it").frame.minY)
    choice.tap()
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
    refused.button("Done").tap()
    expect(refused.screen("closet"), "where it came from")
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
    page.button("Anything specific?").tap()
    expect(page.screen("specifics"), "the page")
    page.toggle("chafed").tap()
    keepScreenshot(of: page.app, "specifics")
  }

  @MainActor
  func testWhatWasMarkedIsStillThereAfterBack() {
    let page = launchStubbed("logVerdict", on: "verdict")
    page.button("A bit cold").tap()
    page.button("Anything specific?").tap()
    expect(page.screen("specifics"), "the page")
    page.toggle("chafed").tap()
    page.back.tap()
    expect(page.button("Log it"), "the verdict")
    XCTAssertTrue(page.button("A bit cold").isSelected, "the verdict that was picked")
    XCTAssertTrue(page.toggle("chafed").isSelected, "the tag that was marked")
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

  @MainActor
  func testTheSystemsAuditPassesInBothThemes() throws {
    for theme in [XCUIDevice.Appearance.light, .dark] {
      for (scenario, screen) in [
        ("logNoDistance", "runDistance"), ("logKit", "attachKit"), ("logVerdict", "verdict")
      ] {
        try launchStubbed(scenario, on: screen, theme).app.audit(for: .screen)
      }
    }
  }

  @MainActor
  func testTheSystemsAuditPassesInTheOtherStates() throws {
    for (scenario, screen) in [
      ("logKitNoSuggestion", "attachKit"), ("logKitUnconfirmed", "attachKit"),
      ("logKitWaitingForWeather", "attachKit"), ("logEmptyCloset", "attachKit"),
      ("logOffline", "attachKit"), ("logRefused", "attachKit"),
      ("logVerdictUnconfirmed", "verdict")
    ] {
      try launchStubbed(scenario, on: screen).app.audit(for: .screen)
    }
  }

  @MainActor
  func testTheSystemsAuditPassesOnThePagesPushedOver() throws {
    let kit = launchStubbed("logKitNoSuggestion", on: "attachKit")
    kit.button("All Tops").tap()
    expect(kit.screen("kitCategory"), "the whole group")
    try kit.app.audit(for: .screen)
    let verdict = launchStubbed("logVerdict", on: "verdict")
    verdict.button("Anything specific?").tap()
    expect(verdict.screen("specifics"), "the page")
    try verdict.app.audit(for: .screen)
  }

  @MainActor
  func testTheSystemsAuditPassesOnceItIsNoted() throws {
    let page = launchStubbed("logVerdict", on: "verdict")
    page.button("A bit cold").tap()
    page.button("Log it").tap()
    expect(page.text(containing: "is now on 9 of 10 runs"), "Noted")
    try page.app.audit(for: .screen)
  }
}
