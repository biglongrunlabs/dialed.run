import XCTest

/// Everything one state of a screen showed, over all its viewports, and what
/// is wrong with it.
struct ScreenReading {
  private(set) var transcript = Transcript()
  private var raised: [AuditIssue] = []
  /// Low contrast on what a bar or the clock partly hid, and the controls that
  /// passed where nothing hid them.
  private var hidden: Set<AuditIssue> = []
  private var passed: Set<String> = []
  /// Text the audit calls out of reach while a sheet is at half height, and
  /// that is not in the sheet.
  private var behind: [AuditIssue] = []
  /// Whether the sheet had no such text, for each look at it at full height.
  private var cleanAtFull: [Bool] = []
  /// Whether the page under the sheet had none, with no sheet over it.
  private let isPageClean: Bool
  /// What a rule of `Measured.swift` cleared, and the number it did so by.
  private(set) var measured: [Measured] = []
  private let larger: [LargerText]
  private var targets: [String: ScreenElement] = [:]
  private var overflows: [String: (element: ScreenElement, window: CGRect)] = [:]
  /// Each control, and whether its middle was ever on screen.
  private var reached: [String: Bool] = [:]
  /// How many views were read, and where the page was each time an issue was
  /// raised: the audit names no element for some, and then this is all there is.
  private var views = 0
  private var places: [AuditIssue: [String]] = [:]
  /// The rows that scroll sideways, which hold what is in them.
  private var rows: [String: SidewaysRow] = [:]
  /// What was ever wholly in the open. What is in a row is left to the row.
  private(set) var whole = SeenWhole()

  init(over page: PageBehind? = nil, larger: [LargerText] = []) {
    isPageClean = page?.isClean == true
    self.larger = larger
  }

  /// Reads the screen as it is now. At the largest text size Apple's audit
  /// finds less than at the default one, so it does not run there.
  @MainActor
  static func of(
    _ app: XCUIApplication, screen: String, isLargest: Bool, over page: PageBehind? = nil,
    larger: [LargerText] = []
  ) throws -> ScreenReading {
    var reading = ScreenReading(over: page, larger: larger)
    try reading.read(app, screen: screen, isLargest: isLargest)
    if !reading.behind.isEmpty, reading.isPageClean, reading.cleanAtFull.isEmpty {
      try app.dragTheSheet(toFull: true)
      try reading.read(app, screen: screen, isLargest: isLargest)
      try app.dragTheSheet(toFull: false)
    }
    return reading
  }

  @MainActor
  private mutating func read(_ app: XCUIApplication, screen: String, isLargest: Bool) throws {
    try app.eachViewport(of: screen, fromTheTop: isLargest) { view in
      guard !isLargest else {
        add(view, issues: [])
        return try lookAlongTheRows(of: view, in: app, screen: screen)
      }
      // Before the audit, which moves the page.
      let picture = app.screenshot().image
      let all = try Self.audit(app)
      let behind = Self.behind(all, in: view)
      let found = all.filter { !behind.contains($0) }
      let open = OpenPart(of: view)
      let hidden = found.filter { $0.issue.type == "contrast" && open.hides($0.frame, label: $0.issue.label) }
        .map(\.issue)
      let measured = found.filter { !hidden.contains($0.issue) }.compactMap { each in
        Measured.contrast(of: each, in: picture) ?? Measured.growth(of: each.issue, in: picture, of: view, to: larger)
      }
      let cleared = Set(measured.map(\.issue))
      add(
        view, issues: found.map(\.issue).filter { !hidden.contains($0) && !cleared.contains($0) },
        hidden: hidden, behind: behind.map(\.issue), measured: measured
      )
    }
  }

  /// Scrolls each row that has something past the side, once, where no bar is
  /// over it.
  @MainActor
  private mutating func lookAlongTheRows(
    of root: ScreenElement, in app: XCUIApplication, screen: String
  ) throws {
    for row in SidewaysRow.split(root.top).rows {
      let key = SidewaysRow.key(row)
      guard var found = rows[key], !found.isLookedAlong, !found.pastTheEdge.isEmpty else { continue }
      try app.withInTheOpen(row, of: root, screen: screen) { row, root in
        found.look(row, in: root)
        try app.lookAlong(&found)
      }
      rows[key] = found
    }
  }

  /// The unreadable text that a sheet at half height does not hold. The audit
  /// mostly names no element for it. One that it names must be outside.
  static func behind(_ found: [Raised], in root: ScreenElement) -> [Raised] {
    let sheet = root.top
    guard TargetWalk.isAtHalfHeight(sheet, in: root) else { return [] }
    return found.filter { each in
      guard each.issue.type == "elementDetection" else { return false }
      guard each.isNamed else { return true }
      return each.frame.map { !$0.isEmpty && !$0.intersects(sheet.frame) } ?? false
    }
  }

  @MainActor
  private static func audit(_ app: XCUIApplication) throws -> [Raised] {
    var found: [Raised] = []
    try app.audit { issue in
      let element = issue.element.flatMap { $0.exists ? $0 : nil }
      found.append(Raised(issue: AuditIssue(issue), frame: element?.frame, isNamed: issue.element != nil))
      // Handled here: the baseline decides, once the screen has been read.
      return true
    }
    return found
  }

  /// `hidden` is the low contrast raised on what is not wholly in view.
  /// `behind` is the text raised that a sheet at half height does not hold.
  /// `measured` is what a measurement cleared, so its control passed here.
  mutating func add(
    _ root: ScreenElement, issues now: [AuditIssue], hidden: [AuditIssue] = [], behind: [AuditIssue] = [],
    measured: [Measured] = []
  ) {
    let view = root.top
    transcript.add(view)
    self.hidden.formUnion(hidden)
    self.measured += measured.filter { !self.measured.contains($0) }
    let open = OpenPart(of: root)
    views += 1
    let place = "view \(views), \(open.place(of: view))"
    for issue in now + hidden + behind {
      places[issue, default: []].append(place)
    }
    let low = Set((now + hidden).filter { $0.type == "contrast" }.map { Self.key($0.label, $0.id) })
    for element in view.all where !element.label.isEmpty && !open.hides(element.frame, label: element.label) {
      let key = Self.key(element.label, element.id)
      if !low.contains(key) {
        passed.insert(key)
      }
    }
    Self.merge(now, into: &raised)
    Self.merge(behind, into: &self.behind)
    if view.id == "sheet", !TargetWalk.isAtHalfHeight(view, in: root) {
      cleanAtFull.append(!now.contains { $0.type == "elementDetection" })
    }
    for element in TargetWalk.tooSmall(in: root) {
      targets[element.line] = element
    }
    let window = view.frame
    let (rest, sideways) = SidewaysRow.split(view)
    for row in sideways {
      rows[SidewaysRow.key(row), default: SidewaysRow(row)].look(row, in: root)
    }
    whole.look(Array(rest.dropFirst()), in: open)
    for element in rest.dropFirst() where !element.frame.isEmpty {
      let isControl = ScreenElement.interactive[element.type] != nil
      if isControl {
        let isSeen = window.contains(CGPoint(x: element.frame.midX, y: element.frame.midY))
        reached[element.line] = reached[element.line] == true || isSeen
      }
      let isPast = element.frame.maxX > window.maxX + 1 || element.frame.minX < window.minX - 1
      if isPast, isControl || !element.label.isEmpty {
        overflows[element.line] = (element, window)
      }
    }
  }

  /// An element in two viewports is one issue; two alike in one are two.
  private static func merge(_ now: [AuditIssue], into list: inout [AuditIssue]) {
    let known = Dictionary(grouping: list, by: \.self).mapValues(\.count)
    for (issue, same) in Dictionary(grouping: now, by: \.self) {
      list += Array(repeating: issue, count: max(0, same.count - (known[issue] ?? 0)))
    }
  }

  /// What the audit raised. Low contrast on a control that a bar partly hid
  /// counts unless the same control passed in this run where nothing hid it:
  /// Apple reads the bar's own pixels as the text's.
  var issues: [AuditIssue] {
    raised + (clearedBehind.isEmpty ? behind : [])
      + hidden.subtracting(cleared).sorted { ($0.label ?? "") < ($1.label ?? "") }
  }

  /// Where the page was each time the issue was raised, or nil for one that no
  /// view raised.
  func places(of issue: AuditIssue) -> [String]? {
    places[issue]
  }

  /// The low contrast that does not count. `checkScreen` prints each.
  var cleared: [AuditIssue] {
    hidden.filter { $0.label != nil && passed.contains(Self.key($0.label, $0.id)) }
      .sorted { ($0.label ?? "") < ($1.label ?? "") }
  }

  /// The unreadable text that does not count: iOS dims the page under a sheet
  /// at half height, and the audit reads what shows of it. It counts unless
  /// both the same sheet at full height and that page on its own have none.
  /// `checkScreen` prints each.
  var clearedBehind: [AuditIssue] {
    isPageClean && !cleanAtFull.isEmpty && !cleanAtFull.contains(false) ? behind : []
  }

  private static func key(_ label: String?, _ id: String?) -> String {
    "\(label ?? "")|\(id ?? "")"
  }

  var tooSmall: [ScreenElement] {
    targets.sorted { $0.key < $1.key }.map(\.value)
  }

  /// What crosses the window's side, with the window it crosses.
  var pastTheEdge: [(element: ScreenElement, window: CGRect)] {
    overflows.sorted { $0.key < $1.key }.map(\.value) + inOrder.flatMap(\.pastTheEdge)
  }

  var neverReached: [String] {
    reached.filter { !$0.value }.keys.sorted() + inOrder.flatMap(\.neverReached)
  }

  /// What a look along its row brought whole onto the screen.
  var clearedSideways: [ScreenElement] {
    inOrder.flatMap(\.cleared)
  }

  private var inOrder: [SidewaysRow] {
    rows.sorted { $0.key < $1.key }.map(\.value)
  }
}

/// An issue as the audit raised it, with where it is. The element it names may
/// be gone by the time it is asked for, and then has no frame.
struct Raised: Equatable {
  let issue: AuditIssue
  let frame: CGRect?
  let isNamed: Bool
}

/// A page with no sheet over it, read in the same test as the sheet that then
/// opens over it.
struct PageBehind {
  let isClean: Bool
}

/// The part of a screen that no bar and no clock is over.
struct OpenPart {
  /// Where the clock ends on the phone the tests run on. It is not in the app's
  /// own tree.
  private static let clock = 62.0
  private let top: Double
  private let bottom: Double
  /// Log a run where it is a bar: it is over the page, and nothing is over it.
  private let logRun: ScreenElement?
  /// The bars, with what is in them, and Close: none of them is under anything.
  private let over: [ScreenElement]

  /// With a sheet open there is nothing over what it holds.
  init(of root: ScreenElement) {
    let window = root.frame
    let close = root.top.all.filter { $0.type == .button && $0.label == "Close" }.flatMap(\.all)
    guard root.top.id != "sheet" else {
      top = root.top.frame.minY
      bottom = root.top.frame.maxY
      logRun = nil
      over = close
      return
    }
    let bars = root.all.filter { [.navigationBar, .tabBar].contains($0.type) && !$0.frame.isEmpty }
    let buttons = root.all.filter { $0.type == .button && $0.label == "Log a run" }
    let isLow = { (bar: ScreenElement) in bar.frame.midY > window.midY }
    top = max(window.minY + Self.clock, bars.filter { !isLow($0) }.map { Double($0.frame.maxY) }.max() ?? 0)
    // Log a run sits on the tab bar. A button of that name in the page does not.
    let low = bars.filter(isLow)
    let onTheBar = buttons.filter { button in
      low.contains { abs(button.frame.maxY - $0.frame.minY) < 24 }
    }
    logRun = onTheBar.first
    over = (bars + onTheBar).flatMap(\.all) + close
    bottom = (low + onTheBar).map { Double($0.frame.minY) }.min() ?? window.maxY
  }

  /// How far the page is scrolled, by the text nearest the top edge and how far
  /// down the screen it starts, and each text that an edge, a bar, the clock or
  /// a button is partly or wholly over.
  func place(of view: ScreenElement) -> String {
    let texts = view.all.dropFirst().filter { !$0.label.isEmpty && !$0.frame.isEmpty && !over.contains($0) }
    guard let first = texts.filter({ $0.frame.maxY > top }).min(by: { $0.frame.maxY < $1.frame.maxY }) else {
      return "no text"
    }
    let buttons = view.all.filter { $0.type == .button && !$0.frame.isEmpty }.map { (frame: $0.frame, parts: $0.all) }
    let covered = texts.filter { text in
      text.frame.intersects(view.frame) && (hides(text.frame) || buttons.contains { button in
        // What holds the button, or is in it, is not under it.
        button.frame.insetBy(dx: 1, dy: 1).intersects(text.frame)
          && !button.parts.contains(text) && !text.frame.contains(button.frame)
      })
    }
    let names = covered.map { "\"\($0.label)\"" }.joined(separator: ", ")
    return "\"\(first.label)\" at \(Int(first.frame.minY.rounded()))" + (names.isEmpty ? "" : ", covered: \(names)")
  }

  /// How far up the page has to go for all of this to be in the open: less than
  /// nothing is down, and nil is never, for what is taller than the open part.
  func way(to frame: CGRect) -> Double? {
    let spare = 8.0
    guard frame.height + 2 * spare <= bottom - top else { return nil }
    if frame.maxY > bottom {
      return frame.maxY - bottom + spare
    }
    return frame.minY < top ? frame.minY - top - spare : 0
  }

  /// A bar, what is in one, or Close: nothing is over it.
  func isOver(_ element: ScreenElement) -> Bool {
    over.contains(element)
  }

  /// How many points of its height are in the open.
  func height(of frame: CGRect) -> Double {
    max(0, min(frame.maxY, bottom) - max(frame.minY, top))
  }

  func shows(someOf frame: CGRect) -> Bool {
    frame.maxY > top && frame.minY < bottom
  }

  func hides(_ frame: CGRect?, label: String? = nil) -> Bool {
    guard let frame, !frame.isEmpty else { return false }
    if let logRun, label == logRun.label, logRun.frame.insetBy(dx: -1, dy: -1).contains(frame) {
      return false
    }
    return frame.minY < top || frame.maxY > bottom
  }
}
