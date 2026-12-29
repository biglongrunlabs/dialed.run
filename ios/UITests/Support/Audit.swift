import XCTest

extension XCUIAccessibilityAuditType {
  /// What a screen of the app is audited for.
  static let screen: XCUIAccessibilityAuditType = [
    .contrast, .hitRegion, .sufficientElementDescription, .dynamicType, .textClipped
  ]
}

@MainActor
extension XCUIApplication {
  /// Apple's audit in three steps: contrast on its own, then what reads the page
  /// where it stands, and last the two types that may move or resize it. Each
  /// type asked for is in exactly one step. Every test audits through here.
  ///
  /// Apple's contrast check cuts a picture of each text out of the screen, and
  /// loops forever over one under 5 pixels tall. The Dynamic Type check resizes
  /// the page and puts it back a few points off, which can leave such a sliver
  /// at the edge. Asked before it, the others see the page where the test left
  /// it.
  func audit(
    for types: XCUIAccessibilityAuditType = .all,
    _ isHandled: @escaping (XCUIAccessibilityAuditIssue) -> Bool = { _ in false }
  ) throws {
    let moving: XCUIAccessibilityAuditType = [.dynamicType, .textClipped]
    let still = types.subtracting(moving)
    let steps = [still.intersection(.contrast), still.subtracting(.contrast), types.intersection(moving)]
    for part in steps where !part.isEmpty {
      try performAccessibilityAudit(for: part, isHandled)
    }
  }
}
