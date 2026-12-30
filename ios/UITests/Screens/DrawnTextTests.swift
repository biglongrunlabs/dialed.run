import XCTest

/// What a text's place is measured at, on pictures drawn here: the good ones
/// get their number, and nothing that is hard to read gets a high one.
final class DrawnTextTests: XCTestCase {
  private let ground = UIColor(white: 0.95, alpha: 1)

  @MainActor
  func testATextOnAPlainGroundGetsItsContrast() throws {
    XCTAssertGreaterThan(try XCTUnwrap(contrast { self.write("Delete", .black) }), 15)
    XCTAssertEqual(try XCTUnwrap(contrast { self.write("Delete", UIColor(white: 0.45, alpha: 1)) }), 4.3, accuracy: 0.5)
    XCTAssertLessThan(try XCTUnwrap(contrast { self.write("Delete", UIColor(white: 0.8, alpha: 1)) }), 2)
  }

  /// Red and blue are far apart in contrast, so reading one as the other shows.
  @MainActor
  func testRedAndBlueAreNotTakenForEachOther() throws {
    XCTAssertEqual(try XCTUnwrap(contrast { self.write("Delete", .red) }), 3.6, accuracy: 0.3)
    XCTAssertEqual(try XCTUnwrap(contrast { self.write("Delete", .blue) }), 7.7, accuracy: 0.5)
  }

  @MainActor
  func testABlackIconDoesNotStandInForAPaleText() throws {
    let pale = UIColor(white: 0.8, alpha: 1)
    let atTheEnd = CGRect(x: 280, y: 16, width: 16, height: 16)
    let beside = CGRect(x: 80, y: 16, width: 16, height: 16)
    for icon in [atTheEnd, beside] {
      XCTAssertLessThan(try XCTUnwrap(contrast { self.write("Delete", pale); self.fill(icon, .black) }), 2)
      XCTAssertNil(contrast { self.write("Delete", UIColor(white: 0.91, alpha: 1)); self.fill(icon, .black) })
    }
    XCTAssertGreaterThan(
      try XCTUnwrap(contrast { self.write("Delete", .black); self.fill(atTheEnd, UIColor(white: 0.45, alpha: 1)) }), 15,
      "an icon needs only 3 to 1"
    )
    XCTAssertNil(contrast { self.write("Delete", .black); self.fill(atTheEnd, pale) })
    XCTAssertLessThan(
      try XCTUnwrap(contrast { self.write("Delete", .black); self.write("later", pale, left: 100) }), 2,
      "one word of two"
    )
  }

  @MainActor
  func testAGroundThatIsNotPlainIsRefused() {
    XCTAssertNil(contrast {
      for left in stride(from: 0.0, to: 300, by: 6) {
        self.fill(CGRect(x: left, y: 0, width: 3, height: 48), UIColor(white: 0.7, alpha: 1))
      }
      self.write("Delete", .black)
    }, "stripes")
    XCTAssertNil(contrast {
      for step in 0 ..< 48 {
        self.fill(CGRect(x: 0, y: step, width: 300, height: 1), UIColor(white: 0.95 - Double(step) / 90, alpha: 1))
      }
      self.write("Delete", .black)
    }, "a shade")
    XCTAssertNil(contrast {
      self.fill(CGRect(x: 0, y: 20, width: 40, height: 28), .gray)
      self.write("Delete", .black)
    }, "a shape from the edge under it")
    XCTAssertNil(contrast {}, "no text")
  }

  /// The page shows in a capsule's corners, and a rule can run along a row.
  @MainActor
  func testAnEdgeRoundTheTextDoesNotCount() throws {
    XCTAssertGreaterThan(try XCTUnwrap(contrast {
      self.fill(CGRect(x: 0, y: 47, width: 300, height: 1), UIColor(white: 0.8, alpha: 1))
      self.write("Delete", .black)
    }), 15)
  }

  @MainActor
  func testATextIsAsTallAsItsLetters() throws {
    let height = { (size: Double) in self.drawn { self.write("Delete", .black, size: size) }?.letterHeight }
    let (small, large) = try (XCTUnwrap(height(17)), XCTUnwrap(height(28)))
    XCTAssertEqual(small, UIFont.systemFont(ofSize: 17, weight: .semibold).capHeight, accuracy: 1.5)
    XCTAssertEqual(large, UIFont.systemFont(ofSize: 28, weight: .semibold).capHeight, accuracy: 1.5)
    let text = { LargerText(label: "Delete", id: "", letterHeight: $0) }
    XCTAssertTrue(text(large).isGrown(from: text(small)))
    XCTAssertFalse(text(small).isGrown(from: text(small)))
    XCTAssertNil(DrawnText(UIImage(), in: CGRect(x: 0, y: 0, width: 10, height: 10)))
  }

  @MainActor
  private func contrast(_ draw: () -> Void) -> Double? {
    drawn(draw)?.contrast
  }

  @MainActor
  private func drawn(_ draw: () -> Void) -> DrawnText? {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 3
    format.opaque = true
    let size = CGSize(width: 300, height: 48)
    let picture = UIGraphicsImageRenderer(size: size, format: format).image { _ in
      fill(CGRect(origin: .zero, size: size), ground)
      draw()
    }
    return DrawnText(picture, in: CGRect(origin: .zero, size: size))
  }

  @MainActor
  private func write(_ words: String, _ color: UIColor, left: Double = 4, size: Double = 17) {
    let font = UIFont.systemFont(ofSize: size, weight: .semibold)
    (words as NSString).draw(at: CGPoint(x: left, y: 6), withAttributes: [.font: font, .foregroundColor: color])
  }

  @MainActor
  private func fill(_ frame: CGRect, _ color: UIColor) {
    color.setFill()
    UIRectFill(frame)
  }
}
