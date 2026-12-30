import DialedDomain
import XCTest

/// A piece's page in each of its states (iOS-2 item 3; design 431).
final class PieceScreenTests: XCTestCase {
  @MainActor
  func testAPieceSaysWhatItIsAndWhatItIsMadeOf() {
    let page = open("Janji Rover Half-zip", in: "closetFull")
    expect(page.heading("Janji Rover Half-zip"), "its name")
    expect(page.text(containing: "87% merino"), "what its body is made of")
    expect(page.button("Shop page, shop.example, opens the web"), "the shop's page")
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
  func testRemoveAsksFirst() {
    let page = open("Patagonia Houdini Jacket", in: "closetFull")
    expect(page.button("Replace"), "Replace")
    page.button("Remove").tapAtRest()
    expect(page.text(containing: "It comes off this piece. This can't be undone."), "the cost")
    keepScreenshot(of: page.app, "remove this photo")
    page.button("Keep it").tapAtRest()
    expect(page.button("Remove"), "the page")
    page.button("Remove").tapAtRest()
    page.button("Remove photo").tapAtRest()
    XCTAssertTrue(page.button("Keep it").waitForNonExistence(timeout: .change), "the sheet closed")
  }

  @MainActor
  func testAPhotoPutOnSinceIsShownAndNotRemoved() {
    let page = open("Patagonia Houdini Jacket", in: "photoReplaced")
    expect(page.text(containing: "Being checked"), "the photo that was there")
    page.button("Remove").tapAtRest()
    page.button("Remove photo").tapAtRest()
    XCTAssertTrue(page.button("Keep it").waitForNonExistence(timeout: .change), "the sheet closed")
    XCTAssertTrue(
      page.text(containing: "Being checked").waitForNonExistence(timeout: .change), "the newer photo"
    )
    keepScreenshot(of: page.app, "the newer photo")
    page.button("Remove").tapAtRest()
    expect(page.button("Keep it"), "it asks again")
    XCTAssertFalse(page.text(containing: "Our end failed.").exists)
    page.button("Remove photo").tapAtRest()
    expect(page.button("Add a photo"), "the newer photo is off")
  }

  @MainActor
  func testAPieceWithNoPhotoOffersOne() {
    let page = open("Janji Rover Half-zip", in: "closetFull")
    expect(page.button("Add a photo"), "the way to add one")
    XCTAssertFalse(page.button("Remove").exists)
  }

  @MainActor
  private func open(
    _ piece: String, in scenario: String, _ theme: XCUIDevice.Appearance? = nil,
    size: String? = nil
  ) -> AppPage {
    let page = launchStubbed(scenario, on: "closet", theme, size: size)
    let tile = page.piece(piece)
    // At the largest text size the later tiles are not there until scrolled to.
    XCTAssertTrue(page.reach(tile), piece)
    tile.tapAtRest()
    expect(page.screen("pieceDetail"), "the piece's page")
    return page
  }
}
