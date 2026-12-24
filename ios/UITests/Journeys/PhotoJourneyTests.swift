import XCTest

/// A photo on a new piece for real: chosen, checked and sent to the lane's own
/// Worker, then shown on the piece's page (#2147, design 433).
///
/// It is a journey because the photo is sent only after the piece it belongs to
/// is saved, and is then read back by another screen.
final class PhotoJourneyTests: XCTestCase {
  @MainActor
  func testAPhotoFromTheCameraReachesThePiece() async throws {
    let page = try await form()
    page.button("Take Photo").tap()
    try addThePiece(page)
  }

  /// The simulator's own library has photos of flowers and water, and Apple's
  /// picker draws them outside the app.
  @MainActor
  func testAPhotoFromTheLibraryReachesThePiece() async throws {
    let page = try await form()
    page.button("Choose from Library").tap()
    let photo = page.firstLibraryPhoto
    XCTAssertTrue(photo.waitForExistence(timeout: 30), "the library")
    photo.tap()
    try addThePiece(page)
  }

  /// Add a piece, filled from its link, with the photo's menu open.
  @MainActor
  private func form() async throws -> AppPage {
    let seed = try SeedClient()
    let account = try await seed.account(journey: "photo")
    let ids = try await seed.seed("full-closet", for: account)
    let link = try XCTUnwrap(ids["link"])
    let app = XCUIApplication()
    app.launchArguments += ["-FakeCamera", "photo", "-dialed.blurFaces", "on"]
    try app.launch(as: account)
    let page = AppPage(app: app)
    XCTAssertTrue(page.piece("Cotton tee").waitForExistence(timeout: 30), "the closet")
    page.button("Add a piece").tap()
    page.field("Paste a product link").tap()
    app.typeText(link)
    page.button("Continue").tap()
    let name = page.field("Model / name")
    XCTAssertTrue(name.waitForExistence(timeout: 20), "the form")
    let filled = expectation(for: NSPredicate(format: "value == %@", "Merino half-zip"), evaluatedWith: name)
    await fulfillment(of: [filled], timeout: 30)
    page.button("Add a photo").tap()
    XCTAssertTrue(page.button("Take Photo").waitForExistence(timeout: 5), "the menu")
    return page
  }

  @MainActor
  private func addThePiece(_ page: AppPage) throws {
    let use = page.button("Use this photo")
    XCTAssertTrue(use.waitForExistence(timeout: 30), "check the blur")
    XCTAssertTrue(
      page.text(containing: "Tap the photo or a cell").waitForExistence(timeout: 30),
      "the look for faces"
    )
    use.tap()
    XCTAssertTrue(page.button("Replace").waitForExistence(timeout: 10), "the photo on the form")
    page.button("Add to closet").tap()
    let piece = page.piece("Harrier Merino half-zip")
    XCTAssertTrue(piece.waitForExistence(timeout: 60), "the piece in the closet")
    piece.tap()
    XCTAssertTrue(page.screen("pieceDetail").waitForExistence(timeout: 10), "its page")
    XCTAssertTrue(
      page.image("Photo 1 of 1").waitForExistence(timeout: 30), "its photo, from the server"
    )
    keepScreenshot(of: page.app, "a piece with its photo")
  }
}
