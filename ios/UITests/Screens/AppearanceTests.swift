import XCTest

/// Whether a picture of a page is light or dark, where a band of the other kind
/// fills most of it.
final class AppearanceTests: XCTestCase {
  @MainActor
  func testABandOverMostOfThePageDoesNotSayWhichItIs() {
    XCTAssertEqual(RunOptions.appearance(of: page(0.95, bandOf: 0.05)), "light")
    XCTAssertEqual(RunOptions.appearance(of: page(0.05, bandOf: 0.95)), "dark")
  }

  /// A page with a band down to 65% of its height.
  @MainActor
  private func page(_ ground: Double, bandOf band: Double) -> UIImage {
    UIGraphicsImageRenderer(size: CGSize(width: 40, height: 200)).image { context in
      UIColor(white: ground, alpha: 1).setFill()
      context.fill(CGRect(x: 0, y: 0, width: 40, height: 200))
      UIColor(white: band, alpha: 1).setFill()
      context.fill(CGRect(x: 0, y: 0, width: 40, height: 130))
    }
  }
}
