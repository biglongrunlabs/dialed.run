import XCTest

/// The rule that sees words cut off with an ellipsis, on words drawn here.
final class DrawnLinesTests: XCTestCase {
  @MainActor
  func testWholeWordsAreCountedByTheirLines() {
    XCTAssertEqual(lines(of: "DIALED"), [false])
    XCTAssertEqual(lines(of: "WAY\nCOLD"), [false, false])
    XCTAssertEqual(lines(of: "A BIT.\nCOLD!"), [false, false], "one dot is a full stop")
  }

  @MainActor
  func testAnEllipsisIsACut() {
    XCTAssertEqual(lines(of: "WAY…"), [true])
    XCTAssertEqual(lines(of: "A BIT\nCO…"), [false, true])
    XCTAssertEqual(lines(of: "DIAL…", in: .white, on: .systemPink), [true])
  }

  @MainActor
  func testNothingDrawnHasNoLines() {
    XCTAssertNil(lines(of: " "))
  }

  @MainActor
  private func lines(of words: String, in ink: UIColor = .black, on ground: UIColor = .white) -> [Bool]? {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 3
    let size = CGSize(width: 80, height: 50)
    let picture = UIGraphicsImageRenderer(size: size, format: format).image { context in
      ground.setFill()
      context.fill(CGRect(origin: .zero, size: size))
      let font = UIFont.systemFont(ofSize: 12, weight: .semibold)
      (words as NSString).draw(at: CGPoint(x: 6, y: 6), withAttributes: [.font: font, .foregroundColor: ink])
    }
    return DrawnLines(picture, in: CGRect(origin: .zero, size: size))?.areCut
  }
}
