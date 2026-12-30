import XCTest

/// Every control a finger acts on is at least 44 points each way
/// (docs/ios/workplan/05-testing.md, section 5, layer B). Apple's audit misses
/// a small button, so this has no baseline.
enum TargetWalk {
  static let smallest = 44.0
  /// In a sheet at half height, which iOS draws smaller than it is laid out
  /// (docs/design-deltas/round-73.md, the owner's answers of 2026-12-28).
  static let smallestAtHalfHeight = 42.0
  /// The one named exception: Apple's own search field on the kit picker's
  /// category page, which iOS draws this tall (owner, 2026-12-29).
  static let applesSearchField = 38.0
  /// A frame of 43.67 is 44 drawn on a 3x screen.
  private static let slack = 0.5

  /// The controls under `root` that are too small and on screen. Apple's own
  /// controls in a navigation or tab bar are exempt by where they are, and one
  /// inside a control of the same type is part of it: a switch has a switch
  /// in it, a segmented control its segments.
  /// With a sheet open, only what is in it is walked, so Apple's drag handle,
  /// which is outside it, is not.
  static func tooSmall(in root: ScreenElement) -> [ScreenElement] {
    let page = root.top
    let least = isAtHalfHeight(page, in: root) ? smallestAtHalfHeight : smallest
    let isCategory = page.all.contains { $0.id == "screen.kitCategory" }
    return walk(page, inside: [], window: page.frame, least: least)
      .filter { !(isCategory && isApplesSearchField($0)) }
  }

  private static func isApplesSearchField(_ element: ScreenElement) -> Bool {
    element.type == .searchField && element.label == "Search"
      && element.frame.width >= smallest && element.frame.height >= applesSearchField - slack
  }

  /// Only a sheet that can be resized has the handle, and only below full
  /// height is one held in from the screen's sides.
  static func isAtHalfHeight(_ page: ScreenElement, in root: ScreenElement) -> Bool {
    page.id == "sheet" && page.frame.width < root.frame.width
      && root.all.contains { $0.label == "Sheet Grabber" }
  }

  private static func walk(
    _ element: ScreenElement, inside parents: [XCUIElement.ElementType], window: CGRect, least: Double
  ) -> [ScreenElement] {
    if [.navigationBar, .tabBar, .keyboard].contains(element.type) {
      return []
    }
    let isPart = parents.contains(element.type) || parents.contains(.segmentedControl)
    let isChecked = ScreenElement.interactive[element.type] != nil && !isPart
      && !element.frame.isEmpty && window.intersects(element.frame)
    let isSmall = min(element.frame.width, element.frame.height) < least - slack
    return (isChecked && isSmall ? [element] : [])
      + element.children.flatMap { walk($0, inside: parents + [element.type], window: window, least: least) }
  }
}
