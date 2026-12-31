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
    page.button("Take Photo").tapAtRest()
    addThePiece(page)
  }

  /// The simulator's own library has photos of flowers and water, and Apple's
  /// picker draws them outside the app.
  @MainActor
  func testAPhotoFromTheLibraryReachesThePiece() async throws {
    let page = try await form()
    page.button("Choose from Library").tapAtRest()
    let photo = page.firstLibraryPhoto
    XCTAssertTrue(photo.waitForExistence(timeout: .server), "the library")
    // Apple draws the picker in another process, where XCTest finds a photo but
    // never calls it hittable. So the tap goes to where the photo is.
    touch("a tap on the photo") {
      photo.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    }
    addThePiece(page)
  }

  /// The server has the photo and the phone does not know it, so the same photo
  /// is sent again, with the key it had.
  @MainActor
  func testAPhotoWhoseAnswerWasLostIsSentAgain() async throws {
    let page = try await form("-LosePhotoAnswer")
    page.button("Take Photo").tapAtRest()
    useThePhoto(page)
    page.button("Add to closet").tapAtRest()
    XCTAssertTrue(
      page.text(containing: "Garment saved, photo didn't.").waitForExistence(timeout: .serverWork),
      "the piece is saved"
    )
    page.button("Try again").tapAtRest()
    openThePiece(page)
  }

  /// Add a piece, filled from its link, with the photo's menu open.
  @MainActor
  private func form(_ arguments: String...) async throws -> AppPage {
    let seed = try SeedClient()
    let account = try await seed.account(journey: "photo")
    let ids = try await seed.seed("full-closet", for: account)
    let link = try XCTUnwrap(ids["link"])
    let app = XCUIApplication()
    app.launchArguments += ["-FakeCamera", "photo", "-dialed.blurFaces", "on"] + arguments
    try app.launch(as: account)
    let page = AppPage(app: app)
    XCTAssertTrue(page.screen("feed").waitForExistence(timeout: .server), "the feed, where the app opens")
    page.tab("Closet").choose()
    XCTAssertTrue(page.piece("Cotton tee").waitForExistence(timeout: .server), "the closet")
    page.button("Add a piece").tapAtRest()
    page.field("Paste a product link").tapAtRest()
    app.typeText(link)
    page.button("Continue").tapAtRest()
    let name = page.field("Model / name, From link")
    XCTAssertTrue(name.waitForExistence(timeout: .server), "the form")
    let filled = expectation(for: NSPredicate(format: "value == %@", "Merino half-zip"), evaluatedWith: name)
    await fulfillment(of: [filled], timeout: .server)
    page.button("Add a photo").tapAtRest()
    XCTAssertTrue(page.button("Take Photo").waitForExistence(timeout: .change), "the menu")
    return page
  }

  @MainActor
  private func addThePiece(_ page: AppPage) {
    useThePhoto(page)
    page.button("Add to closet").tapAtRest()
    openThePiece(page)
  }

  @MainActor
  private func useThePhoto(_ page: AppPage) {
    let use = page.button("Use this photo")
    XCTAssertTrue(use.waitForExistence(timeout: .server), "check the blur")
    XCTAssertTrue(
      page.text(containing: "Tap the photo or a cell").waitForExistence(timeout: .server),
      "the look for faces"
    )
    use.tapAtRest()
    XCTAssertTrue(page.button("Replace").waitForExistence(timeout: .change), "the photo on the form")
  }

  @MainActor
  private func openThePiece(_ page: AppPage) {
    let piece = page.piece("Harrier Merino half-zip")
    XCTAssertTrue(piece.waitForExistence(timeout: .serverWork), "the piece in the closet")
    piece.tapAtRest()
    XCTAssertTrue(page.screen("pieceDetail").waitForExistence(timeout: .change), "its page")
    XCTAssertTrue(
      page.image("Photo 1 of 1").waitForExistence(timeout: .server), "its photo, from the server"
    )
    keepScreenshot(of: page.app, "a piece with its photo")
  }
}
