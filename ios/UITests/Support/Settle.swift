import XCTest

@MainActor
extension XCUIApplication {
  /// Waits until nothing on screen changes: no keyboard, no activity
  /// indicator, and two looks in a row the same. Checked in the middle of a
  /// transition, the audit answers differently on different devices. With
  /// `withKeyboard`, one may be up.
  func settled(timeout: TimeInterval = 10, withKeyboard: Bool = false) throws -> ScreenElement {
    let end = Date(timeIntervalSinceNow: timeout)
    var last = try ScreenElement(snapshot())
    repeat {
      RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.15))
      let now = try ScreenElement(snapshot())
      let isBusy = now.all.contains { $0.type == .activityIndicator } || (now.hasKeyboard && !withKeyboard)
      if now == last, !isBusy {
        return now
      }
      last = now
    } while Date() < end
    throw ScreenCheckError.neverSettled
  }

  /// What a screen scrolls: the first list or scroll view under its root, or
  /// under the brand's sheet while one is open over it.
  func scroller(of screen: String) -> XCUIElement? {
    let sheet = descendants(matching: .any)["sheet"].firstMatch
    let root = sheet.exists ? sheet : descendants(matching: .any)["screen.\(screen)"].firstMatch
    if ScreenElement.scrollers.contains(root.elementType) {
      return root
    }
    return ScreenElement.scrollers.map { root.descendants(matching: $0).firstMatch }.first { $0.exists }
  }

  /// How far apart the stops of `eachViewport` are, in heights of what scrolls.
  static let step = 0.6
  /// How fast a drag goes, in points a second. At XCTest's own 500 a page
  /// glides on after the finger has gone, by 136 points after a stop's drag and
  /// by 220 after a short one, however long the finger was still before it
  /// lifted. At 250 it stops where it was dragged (2026-12-30).
  static let dragSpeed = XCUIGestureVelocity(rawValue: 250)

  /// Visits a settled screen one viewport at a time, from where it is to its
  /// end, and puts it back. Lazy rows exist only while they are on screen. With
  /// a sheet open it is the sheet that is scrolled: the page under it is out of
  /// reach, and has states of its own. `fromTheTop` first goes up to what is
  /// above, for a page that a test has scrolled.
  func eachViewport(
    of screen: String, fromTheTop: Bool = false, _ visit: (ScreenElement) throws -> Void
  ) throws {
    var view = try settled()
    let scroller = scroller(of: screen)
    var above = 0
    // Only while something is above. A sheet pulled down at its top would close.
    while fromTheTop, let scroller, above < 40, view.top.hasSomethingAbove {
      move("a drag down", from: view) { scroller.drag(from: 0.2, to: 0.8) }
      let next = try settled()
      guard next != view else { break }
      above += 1
      view = next
    }
    try visit(view)
    guard let scroller else { return }
    var drags = 0
    while drags < 40 {
      move("a drag up", from: view) { scroller.drag(from: 0.8, to: 0.2) }
      let next = try settled()
      if next == view {
        break
      }
      try next.isNoFurther(than: scroller.frame.height * Self.step, from: view, on: screen)
      drags += 1
      view = next
      try visit(view)
    }
    guard drags < 40 else { throw ScreenCheckError.endless(screen) }
    for _ in 0 ..< max(0, drags - above) {
      move("a drag back down") { scroller.drag(from: 0.2, to: 0.8) }
    }
    _ = try settled()
  }

  /// Drags the sheet that is open to full height, or back to half.
  func dragTheSheet(toFull isUp: Bool) throws {
    let isThere = { (root: ScreenElement) in
      root.top.id == "sheet" && TargetWalk.isAtHalfHeight(root.top, in: root) != isUp
    }
    let view = try settled()
    guard !isThere(view) else { return }
    let sheet = descendants(matching: .any)["sheet"].firstMatch
    // Between the grabber and what the sheet holds.
    let top = sheet.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0)).withOffset(CGVector(dx: 0, dy: 12))
    move("a drag of the sheet", from: view) {
      top.press(
        forDuration: 0.05, thenDragTo: top.withOffset(CGVector(dx: 0, dy: isUp ? -400 : 360)),
        withVelocity: Self.dragSpeed, thenHoldForDuration: 0.1
      )
    }
    guard try isThere(settled()) else { throw ScreenCheckError.sheetStayed }
  }
}

extension ScreenElement {
  /// Where `XCUIApplication.scroller(of:)` looks for what scrolls, in its order.
  static let scrollers: [XCUIElement.ElementType] = [.collectionView, .table, .scrollView]

  /// The same as `XCUIApplication.scroller(of:)`, in a look at the screen.
  func scroller(of screen: String) -> ScreenElement? {
    let root = all.first { $0.id == "sheet" } ?? all.first { $0.id == "screen.\(screen)" }
    guard let root, !Self.scrollers.contains(root.type) else { return root }
    return Self.scrollers.lazy.compactMap { type in root.all.first { $0.type == type } }.first
  }

  /// Throws when what scrolls went further than the finger did since `before`,
  /// or shows nothing of what it showed: what was between was never read. A tab
  /// bar or a title is in both looks however far it went, so neither counts.
  func isNoFurther(than asked: Double, from before: ScreenElement, on screen: String) throws {
    let looks = (before.scroller(of: screen), scroller(of: screen))
    let moved = looks.0.flatMap { old in looks.1.flatMap { SidewaysRow.shift(from: old, to: $0, along: \.minY) } }
    guard let moved, abs(moved) <= asked + 24 else {
      throw ScreenCheckError.glided(asked: asked, moved: moved)
    }
  }
}

private extension ScreenElement {
  /// Whether the middle of a control or a text is over this one's top edge.
  var hasSomethingAbove: Bool {
    all.dropFirst().contains { !$0.frame.isEmpty && !$0.label.isEmpty && $0.frame.midY < frame.minY }
  }
}

@MainActor
extension XCUIElement {
  /// A drag slow enough that nothing glides on after it.
  func drag(from start: Double, to end: Double) {
    // Near the edge, where a drag starts on no control.
    let point = { (height: Double) in self.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: height)) }
    point(start).press(
      forDuration: 0.05, thenDragTo: point(end),
      withVelocity: XCUIApplication.dragSpeed, thenHoldForDuration: 0.1
    )
  }
}

@MainActor
extension AppPage {
  /// Scrolls the sheet up to its Close, as a runner does who has scrolled past
  /// it. Not once it is in view: a sheet pulled down at its top would close.
  func scrollBackToClose() {
    let sheet = app.descendants(matching: .any)["sheet"].firstMatch
    for _ in 0 ..< 6 where pressableClose == nil {
      sheet.drag(from: 0.4, to: 0.8)
    }
  }

  /// Scrolls by a thumb's width, as a runner may before a press. What is
  /// pressed next has moved since the page last changed for any other reason.
  func scrollALittle() {
    app.drag(from: 0.56, to: 0.5)
  }
}

enum ScreenCheckError: Error, CustomStringConvertible {
  case neverSettled
  case endless(String)
  case sheetStayed
  case rowStayed
  case pageStayed
  case glided(asked: Double, moved: Double?)
  case wrongAppearance(String)

  var description: String {
    switch self {
    case .neverSettled: "the screen never settled: a keyboard, an activity indicator or something moving is still there"
    case let .wrongAppearance(asked): "the run asked for \(asked), and the screen was never drawn in it"
    case .sheetStayed: "the sheet did not go to the height it was dragged to"
    case .rowStayed: "a row that was scrolled sideways did not go back"
    case .pageStayed: "the page did not go back after it was scrolled to a row, so part of it may not have been read"
    case let .glided(asked, moved):
      "the page was dragged \(Int(asked)) points and went \(moved.map { "\(Int($0))" } ?? "too far to tell"), "
        + "so part of it may not have been read"
    case let .endless(screen): "\(screen) still scrolls after 40 viewports; check it with less data"
    }
  }
}
