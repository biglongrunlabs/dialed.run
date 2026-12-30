import XCTest

/// A row inside a page that scrolls sideways, and which of its parts have been
/// seen whole. At the largest text size a part past the screen's side is a
/// finding until a look along the row has had all of it on screen, so a row
/// that is cut off and does not scroll stays one, and so does a part wider
/// than its row (owner, 2026-12-29).
struct SidewaysRow {
  /// One control or text, told from another of the same name by where it is in
  /// what the row holds.
  private struct Part {
    let element: ScreenElement
    let window: CGRect
    let left: Double
    var isPast = false
    var isWhole = false
    var isReached = false
    /// How often it was near enough to be brought to the middle.
    var tries = 0
  }

  /// One drag goes this much of the row's width at most.
  private static let reach = 0.6
  private var parts: [Part] = []
  /// How far the row has gone from where it was found.
  private(set) var offset = 0.0
  private var last: ScreenElement
  /// Each row is looked along once.
  var isLookedAlong = false

  init(_ row: ScreenElement) {
    last = row
  }

  var frame: CGRect {
    last.frame
  }

  /// What is in no row, and the rows: a scroll view within what the page
  /// scrolls. The page's own scroll view is never dragged sideways.
  static func split(
    _ element: ScreenElement, isInScroller: Bool = false
  ) -> (rest: [ScreenElement], rows: [ScreenElement]) {
    let isScroller = [.scrollView, .collectionView, .table].contains(element.type)
    if isScroller, isInScroller {
      return ([element], [element])
    }
    let under = element.children.map { split($0, isInScroller: isInScroller || isScroller) }
    return ([element] + under.flatMap(\.rest), under.flatMap(\.rows))
  }

  /// The same for a row in every viewport that it is in.
  static func key(_ row: ScreenElement) -> String {
    ([row.id, "\(row.frame.minX) \(row.frame.width)"] + parts(of: row).map(name)).joined(separator: "\n")
  }

  /// What tells one part from another. Not its `line`, where every number is the
  /// same: two pieces may differ by one.
  private static func name(_ element: ScreenElement) -> String {
    "\(element.type.rawValue)|\(element.label)|\(element.value)|\(element.id)"
  }

  private static func parts(of row: ScreenElement) -> [ScreenElement] {
    row.all.dropFirst().filter { element in
      !element.frame.isEmpty && !element.label.contains("scroll bar")
        && (ScreenElement.interactive[element.type] != nil || !element.label.isEmpty)
    }
  }

  /// Notes what of the row shows now.
  mutating func look(_ row: ScreenElement, in root: ScreenElement) {
    let window = root.top.frame
    let shown = row.frame.intersection(window).insetBy(dx: -1, dy: -1)
    let open = OpenPart(of: root)
    for element in Self.parts(of: row) {
      let frame = element.frame
      let left = frame.minX - row.frame.minX + offset
      let known = parts.firstIndex { Self.name($0.element) == Self.name(element) && abs($0.left - left) < 2 }
      let index = known ?? parts.count
      if known == nil {
        parts.append(Part(element: element, window: window, left: left))
      }
      let isSeen = window.contains(CGPoint(x: frame.midX, y: frame.midY))
      parts[index].isReached = parts[index].isReached || isSeen
      if shown.contains(frame), !open.hides(frame, label: element.label) {
        parts[index].isWhole = true
      } else if !parts[index].isWhole, frame.maxX > window.maxX + 1 || frame.minX < window.minX - 1 {
        parts[index].isPast = true
      }
    }
    last = row
  }

  /// Notes the row after a drag, and says whether it went anywhere. A row whose
  /// parts can't be told apart has not, as far as anyone can say.
  mutating func hasMoved(to row: ScreenElement, in root: ScreenElement) -> Bool {
    guard let shift = Self.shift(from: last, to: row), abs(shift) >= 1 else { return false }
    offset += shift
    look(row, in: root)
    return true
  }

  /// From the parts that both looks have once.
  static func shift(from before: ScreenElement, to now: ScreenElement) -> Double? {
    let places = { (row: ScreenElement) in
      Dictionary(grouping: parts(of: row).filter { $0.type != .other }, by: name)
        .compactMapValues { $0.count == 1 ? $0.first.map { Double($0.frame.minX) } : nil }
    }
    let old = places(before)
    let shifts = places(now).compactMap { name, left in old[name].map { $0 - left } }.sorted()
    return shifts.isEmpty ? nil : shifts[shifts.count / 2]
  }

  /// How far to go to have the next part in the middle, or a drag further on
  /// for what the row makes only as it comes.
  mutating func wayOn() -> Double {
    let most = frame.width * Self.reach
    let next = parts.indices
      .filter { parts[$0].isPast && !parts[$0].isWhole && parts[$0].tries < 4 }
      .filter { parts[$0].element.frame.width <= frame.width + 1 }
      .min { parts[$0].left < parts[$1].left }
    guard let next else { return most }
    let way = parts[next].left + parts[next].element.frame.width / 2 - offset - frame.width / 2
    if abs(way) < most {
      parts[next].tries += 1
    }
    // Never back past where the row was found: at its start that would be the
    // system's swipe to the page before.
    return min(max(way, -min(most, max(offset, 0))), most)
  }

  /// What is past the side, and was never whole.
  var pastTheEdge: [(element: ScreenElement, window: CGRect)] {
    parts.filter { $0.isPast && !$0.isWhole }.map { ($0.element, $0.window) }
  }

  /// What was past the side until the row was scrolled. `checkScreen` prints each.
  var cleared: [ScreenElement] {
    parts.filter { $0.isPast && $0.isWhole }.map(\.element)
  }

  var neverReached: [String] {
    parts.filter { ScreenElement.interactive[$0.element.type] != nil && !$0.isReached }.map(\.element.line)
  }
}

@MainActor
extension XCUIApplication {
  /// Scrolls a row to its end, a part at a time, and puts it back.
  func lookAlong(_ row: inout SidewaysRow) throws {
    row.isLookedAlong = true
    var drags = 0
    while drags < 40, try drag(&row, by: row.wayOn()) {
      drags += 1
    }
    guard drags < 40 else { throw ScreenCheckError.endless("a row that goes sideways") }
    let most = row.frame.width * 0.6
    while drags < 80, row.offset > 1, try drag(&row, by: -min(row.offset, most)) {
      drags += 1
    }
    guard abs(row.offset) < 24 else { throw ScreenCheckError.rowStayed }
  }

  /// Shows the row whole, for as long as `look` takes, and puts the page back.
  /// A tall row may be partly under a bar at every stop of `eachViewport`. One
  /// that the next stop shows is left to it, and one that is taller than the
  /// open part of the screen is never looked at.
  func withInTheOpen(
    _ row: ScreenElement, of root: ScreenElement, screen: String,
    _ look: (_ row: ScreenElement, _ root: ScreenElement) throws -> Void
  ) throws {
    guard var way = OpenPart(of: root).way(to: row.frame) else { return }
    guard way != 0 else { return try look(row, root) }
    guard let scroller = scroller(of: screen) else { return }
    let height = scroller.frame.height
    // A drag falls a few points short.
    let next = [0, 20].map { row.frame.offsetBy(dx: 0, dy: $0 - height * Self.step) }
    guard way < 0 || !next.allSatisfy({ OpenPart(of: root).way(to: $0) == 0 }) else { return }
    var (now, view) = (row, root)
    for _ in 0 ..< 4 where way != 0 {
      scroller.drag(up: way, of: height)
      view = try settled()
      guard let same = SidewaysRow.split(view.top).rows.first(where: {
        SidewaysRow.key($0) == SidewaysRow.key(row)
      }), abs(same.frame.minY - now.frame.minY) >= 1 else { break }
      now = same
      way = OpenPart(of: view).way(to: now.frame) ?? 0
    }
    if !OpenPart(of: view).hides(now.frame) {
      try look(now, view)
    }
    let back = now.frame.minY - row.frame.minY
    guard abs(back) >= 1 else { return }
    scroller.drag(up: back, of: height)
    _ = try settled()
  }

  /// Whether the row went anywhere.
  private func drag(_ row: inout SidewaysRow, by way: Double) throws -> Bool {
    let frame = row.frame
    // The first points of a drag only tell it from a tap.
    let travel = way < 0 ? min(way - 10, -20) : max(way + 10, 20)
    let point = { (across: Double) in
      self.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: across, dy: frame.maxY - 3))
    }
    point(frame.midX + travel / 2).press(
      forDuration: 0.05, thenDragTo: point(frame.midX - travel / 2),
      withVelocity: .default, thenHoldForDuration: 0.1
    )
    let root = try settled()
    let now = SidewaysRow.split(root.top).rows.first { other in
      abs(other.frame.minY - frame.minY) < 1 && abs(other.frame.minX - frame.minX) < 1
    }
    return now.map { row.hasMoved(to: $0, in: root) } ?? false
  }
}

@MainActor
private extension XCUIElement {
  /// Moves what it scrolls up by so many points, or down for less than nothing.
  func drag(up way: Double, of height: Double) {
    // The first points of a drag only tell it from a tap.
    let travel = way < 0 ? min(way - 10, -20) : max(way + 10, 20)
    let part = min(max(travel / height, -XCUIApplication.step), XCUIApplication.step)
    drag(from: 0.5 + part / 2, to: 0.5 - part / 2)
  }
}
