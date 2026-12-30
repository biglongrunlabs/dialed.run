import XCTest

/// How much of each text and control was ever in the open at one stop. A page
/// is read a screen at a time, so a part that is taller than what two stops
/// share can be cut by a bar at both. What Apple's audit says of its contrast
/// or its size may then be about the half that showed.
struct SeenWhole {
  struct Part {
    let element: ScreenElement
    /// The most points of its height in the open at one stop.
    var seen: Double

    var isWhole: Bool {
      seen >= element.frame.height - 1
    }
  }

  private var parts: [String: Part] = [:]

  /// Notes what one stop shows. Two parts of one name and type count as one.
  mutating func look(_ elements: [ScreenElement], in open: OpenPart) {
    for element in elements where !element.label.isEmpty && !element.frame.isEmpty && !open.isOver(element) {
      let key = "\(element.type.rawValue)|\(element.label)|\(element.id)"
      let seen = max(parts[key]?.seen ?? 0, open.height(of: element.frame))
      parts[key] = Part(element: element, seen: seen)
    }
  }

  /// What was only ever in the open in part, by name.
  var never: [Part] {
    parts.filter { $0.value.seen > 0 && !$0.value.isWhole }.sorted { $0.key < $1.key }.map(\.value)
  }

  /// How many were not in the open at all. At the usual text size a page is read
  /// from where the test left it, so what is above that is not looked at.
  var unseen: Int {
    parts.count { $0.value.seen <= 0 }
  }
}
