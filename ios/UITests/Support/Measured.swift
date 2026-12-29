import XCTest

/// A finding of the audit's that a measurement in the same run shows is not so,
/// and the measurement (round 73). `checkScreen` prints each.
struct Measured: Equatable {
  let issue: AuditIssue
  let why: String

  /// Low contrast on a text that is drawn at 7 to 1 or more on a plain ground.
  /// `DrawnText` says nothing of a ground that is not plain, and then the
  /// finding stands.
  @MainActor
  static func contrast(of raised: Raised, in picture: UIImage) -> Measured? {
    guard
      raised.issue.type == "contrast", raised.issue.label?.isEmpty == false, let frame = raised.frame,
      let drawn = DrawnText(picture, in: frame)?.contrast, drawn >= 7
    else { return nil }
    return Measured(issue: raised.issue, why: "drawn at \(tenths(drawn)) to 1 on a plain ground")
  }

  /// A text that the audit says keeps its size, and that this run saw a fifth
  /// taller or more at a large text size. The audit loses a text that moves
  /// when the size changes, as a tile does when two columns become one.
  @MainActor
  static func growth(
    of issue: AuditIssue, in picture: UIImage, of root: ScreenElement, to larger: [LargerText]
  ) -> Measured? {
    guard
      issue.type == "dynamicType",
      let then = larger.first(where: { $0.label == issue.label && $0.id == issue.id }),
      let now = LargerText(then.label, in: root, picture), now.id == then.id, then.isGrown(from: now)
    else { return nil }
    return Measured(
      issue: issue,
      why: "its letters go from \(tenths(now.letterHeight)) to \(tenths(then.letterHeight)) points"
    )
  }

  private static func tenths(_ value: Double) -> String {
    "\((value * 10).rounded() / 10)"
  }
}

/// How tall a text's letters are drawn, where nothing hides it.
struct LargerText: Equatable {
  let label: String
  let id: String
  let letterHeight: Double

  init(label: String, id: String, letterHeight: Double) {
    self.label = label
    self.id = id
    self.letterHeight = letterHeight
  }

  /// Nil where the text is not wholly in view, or no letters are found.
  @MainActor
  init?(_ label: String, in root: ScreenElement, _ picture: UIImage) {
    let open = OpenPart(of: root)
    let text = root.top.all.first { $0.type == .staticText && $0.label == label && !open.hides($0.frame) }
    guard let text, let height = DrawnText(picture, in: text.frame)?.letterHeight else { return nil }
    self.init(label: label, id: text.id, letterHeight: height)
  }

  func isGrown(from other: LargerText) -> Bool {
    letterHeight >= other.letterHeight * 1.2
  }
}

@MainActor
extension DrawnText {
  init?(_ picture: UIImage, in frame: CGRect) {
    guard let image = picture.cgImage else { return nil }
    self.init(image, in: frame, scale: picture.scale)
  }
}

@MainActor
extension XCTestCase {
  /// Scrolls to a text and measures it at the large size the app was launched
  /// at, for `checkScreen` at the ordinary one. The text has to be wholly in view, and
  /// the audit has to find nothing wrong with how it grows.
  func textAtALargeSize(
    _ page: AppPage, _ label: String, file: StaticString = #filePath, line: UInt = #line
  ) -> [LargerText] {
    let app = page.app
    page.scrollIntoTheOpen(label)
    do {
      let root = try app.settled()
      guard let text = LargerText(label, in: root, app.screenshot().image) else {
        XCTFail("\(label) is not wholly in view", file: file, line: line)
        return []
      }
      var isFixed = false
      try app.audit(for: .dynamicType) { issue in
        isFixed = isFixed || AuditIssue(issue).label == label
        return true
      }
      XCTAssertFalse(isFixed, "\(label) keeps its size at a large one too", file: file, line: line)
      return isFixed ? [] : [text]
    } catch {
      XCTFail("\(label) at a large size: \(error)", file: file, line: line)
      return []
    }
  }
}
