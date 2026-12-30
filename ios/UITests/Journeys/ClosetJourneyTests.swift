import XCTest

/// Adding a piece by its link for real: the read, the form it fills, the add,
/// the closet and the piece's own page, against the lane's own Worker (#1971,
/// design 431).
///
/// It is a journey because it crosses three screens and the Worker's own read
/// of the link. The seeded page has been read already, so nothing goes out to
/// the internet.
final class ClosetJourneyTests: XCTestCase {
  @MainActor
  func testAPastedLinkBecomesAPieceThatOpens() async throws {
    let seed = try SeedClient()
    let account = try await seed.account(journey: "closet")
    let ids = try await seed.seed("full-closet", for: account)
    let link = try XCTUnwrap(ids["link"])

    let app = XCUIApplication()
    try app.launch(as: account)
    let page = AppPage(app: app)
    XCTAssertTrue(page.screen("feed").waitForExistence(timeout: .server), "the feed, where the app opens")
    page.tab("Closet").tapAtRest()
    XCTAssertTrue(page.piece("Cotton tee").waitForExistence(timeout: .server), "the closet")
    XCTAssertTrue(page.heading("Closet, 6 pieces").exists, "the retired one is left out")
    XCTAssertFalse(page.piece("Harrier Merino half-zip").exists, "not there yet")

    page.button("Add a piece").tapAtRest()
    page.field("Paste a product link").tapAtRest()
    page.app.typeText(link)
    page.button("Continue").tapAtRest()
    let name = page.field("Model / name, From link")
    XCTAssertTrue(name.waitForExistence(timeout: .server), "the form")
    let filled = expectation(for: NSPredicate(format: "value == %@", "Merino half-zip"), evaluatedWith: name)
    await fulfillment(of: [filled], timeout: .server)
    keepScreenshot(of: app, "add by link, from the server")

    page.button("Add to closet").tapAtRest()
    let piece = page.piece("Harrier Merino half-zip")
    XCTAssertTrue(piece.waitForExistence(timeout: .server), "the piece in the closet")
    XCTAssertTrue(page.heading("Closet, 7 pieces").exists, "one more")
    piece.tapAtRest()
    XCTAssertTrue(page.screen("pieceDetail").waitForExistence(timeout: .change), "its page")
    XCTAssertTrue(page.text(containing: "Merino half-zip").waitForExistence(timeout: .server), "its name")
    keepScreenshot(of: app, "the piece, from the server")
  }
}
