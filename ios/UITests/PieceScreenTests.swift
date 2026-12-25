import DialedDomain
import XCTest

/// A piece's page in each of its states (iOS-2 item 3; design 431).
final class PieceScreenTests: XCTestCase {
  @MainActor
  func testAPieceSaysWhatItIsAndWhatItIsMadeOf() {
    let page = open("Janji Rover Half-zip", in: "closetFull")
    expect(page.heading("Janji Rover Half-zip"), "its name")
    expect(page.text(containing: "87% merino"), "what its body is made of")
    expect(page.button("Shop page, opens the web"), "the shop's page")
    expect(page.button("Retire, opens the web"), "Retire")
    keepScreenshot(of: page.app, "piece")
    checkScreen(page.app, .pieceDetail, state: "piece")
  }

  @MainActor
  func testAtTheLargestTextInDark() {
    let page = open(
      "Janji Rover Half-zip", in: "closetFull", .dark,
      size: "UICTContentSizeCategoryAccessibilityXXXL"
    )
    expect(page.heading("Janji Rover Half-zip"), "its name")
    keepScreenshot(of: page.app, "piece, largest text")
  }

  @MainActor
  func testAPhotoBeingCheckedSaysSo() {
    let page = open("Patagonia Houdini Jacket", in: "closetFull")
    expect(page.text(containing: "Being checked"), "the check")
    keepScreenshot(of: page.app, "piece, its photo being checked")
    checkScreen(page.app, .pieceDetail, state: "piece-its-photo-being-checked")
  }

  @MainActor
  func testWhatTheListKnewStaysWhileTheRestLoads() {
    let page = open("Janji Rover Half-zip", in: "pieceLoading")
    expect(page.heading("Janji Rover Half-zip"), "its name")
    XCTAssertFalse(page.text(containing: "87% merino").exists)
    keepScreenshot(of: page.app, "piece, loading")
    checkScreen(page.app, .pieceDetail, state: "piece-loading")
  }

  @MainActor
  func testWithNoConnectionItSaysWhy() {
    let page = open("Janji Rover Half-zip", in: "pieceOffline")
    expect(page.text(containing: "Your connection dropped."), "the reason")
    expect(page.button("Try again"), "Try again")
    expect(page.heading("Janji Rover Half-zip"), "what the list knew")
    keepScreenshot(of: page.app, "piece, offline")
    checkScreen(page.app, .pieceDetail, state: "piece-offline")
  }

  @MainActor
  private func open(
    _ piece: String, in scenario: String, _ theme: XCUIDevice.Appearance? = nil,
    size: String? = nil
  ) -> AppPage {
    let page = launchStubbed(scenario, on: "closet", theme, size: size)
    page.piece(piece).tap()
    expect(page.screen("pieceDetail"), "the piece's page")
    return page
  }
}
