import XCTest

/// A word drawn so thin that its strokes have no solid middle, cut from a
/// picture of the kit picker. On stripes it is as the picker drew it; on the
/// plain ground the stripes round it are painted over. It gets its contrast, and
/// what is hard to read beside it, or in its place, does not.
final class ThinTextTests: XCTestCase {
  private static let ground = UIColor(red: 227 / 255, green: 226 / 255, blue: 216 / 255, alpha: 1)

  @MainActor
  func testAThinWordOnAPlainGroundGetsItsContrast() throws {
    XCTAssertEqual(try XCTUnwrap(contrast(of: picture("thin-word"))), 15.1, accuracy: 0.2)
  }

  @MainActor
  func testAThinWordOnStripesIsRefused() throws {
    XCTAssertNil(try contrast(of: picture("thin-word-on-stripes")))
  }

  @MainActor
  func testAPaleThinWordNeverGetsTheDarkOnesNumber() throws {
    let word = try picture("thin-word")
    XCTAssertEqual(try XCTUnwrap(contrast(of: faded(word, 0.55))), 3, accuracy: 0.4, "pale")
    XCTAssertNil(contrast(of: faded(word, 0.92)), "nearly the ground's colour")
    let half = CGRect(x: word.size.width / 2, y: 0, width: word.size.width / 2, height: word.size.height)
    XCTAssertNil(contrast(of: faded(word, 0.55, in: half)), "half of it pale")
  }

  @MainActor
  private func contrast(of picture: UIImage) -> Double? {
    DrawnText(picture, in: CGRect(origin: .zero, size: picture.size))?.contrast
  }

  @MainActor
  private func picture(_ name: String) throws -> UIImage {
    let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: "png"))
    return try XCTUnwrap(UIImage(data: Data(contentsOf: url), scale: 3))
  }

  /// The word with the ground's colour laid over it.
  @MainActor
  private func faded(_ word: UIImage, _ share: Double, in part: CGRect? = nil) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 3
    format.opaque = true
    return UIGraphicsImageRenderer(size: word.size, format: format).image { context in
      word.draw(at: .zero)
      Self.ground.withAlphaComponent(share).setFill()
      context.fill(part ?? CGRect(origin: .zero, size: word.size), blendMode: .normal)
    }
  }
}
