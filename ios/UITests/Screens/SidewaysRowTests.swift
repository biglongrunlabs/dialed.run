import XCTest

/// What clears a part of a row that scrolls sideways, over elements made up
/// here; the app is not launched. `HarnessScreenTests` scrolls a real one.
final class SidewaysRowTests: XCTestCase {
  func testAPartOfARowIsClearedOnlyOnceItWasWhole() {
    // Tiles 1 to 3 at 16, 216 and 416, and a wide one at 616, in a row 368 wide.
    let page = { (offset: Double, top: Double) in
      let tile = { (label: String, left: Double, width: Double) in
        ScreenElement(
          type: .button, label: label, frame: CGRect(x: 16 + left - offset, y: top, width: width, height: 80)
        )
      }
      let row = ScreenElement(
        type: .scrollView, frame: CGRect(x: 16, y: top, width: 368, height: 80),
        children: [tile("Tile 1", 0, 180), tile("Tile 2", 200, 180), tile("Tile 3", 400, 180), tile("Wide", 600, 500)]
      )
      let scroller = ScreenElement(
        type: .scrollView, frame: CGRect(x: 0, y: 0, width: 400, height: 800), children: [row]
      )
      return self.element(.application, children: [scroller])
    }
    let rowOf = { (root: ScreenElement) in SidewaysRow.split(root).rows[0] }
    let start = page(0, 300)
    var row = SidewaysRow(rowOf(start))
    row.look(rowOf(start), in: start)
    let names = { (row: SidewaysRow) in row.pastTheEdge.map(\.element.label) }
    XCTAssertEqual(names(row), ["Tile 3", "Wide"])
    XCTAssertEqual(row.neverReached, ["button, Tile :n", "button, Wide"])
    XCTAssertFalse(row.hasMoved(to: rowOf(start), in: start), "it does not scroll")
    XCTAssertTrue(row.hasMoved(to: rowOf(page(150, 300)), in: page(150, 300)))
    XCTAssertEqual(names(row), ["Tile 3", "Wide"], "in view, and not whole")
    XCTAssertTrue(row.hasMoved(to: rowOf(page(300, 300)), in: page(300, 300)))
    XCTAssertEqual(row.offset, 300)
    XCTAssertEqual(names(row), ["Wide"], "wider than its row")
    XCTAssertEqual(row.cleared.map(\.label), ["Tile 3"])

    var low = SidewaysRow(rowOf(page(0, 760)))
    low.look(rowOf(page(0, 760)), in: page(0, 760))
    XCTAssertTrue(low.hasMoved(to: rowOf(page(300, 760)), in: page(300, 760)))
    XCTAssertEqual(names(low).contains("Tile 3"), true, "cut by the screen's bottom")
  }

  func testAPagesOwnScrollViewIsNoRow() {
    let wide = ScreenElement(type: .button, label: "Wide", frame: CGRect(x: 0, y: 0, width: 500, height: 40))
    let page = element(.scrollView, children: [wide])
    XCTAssertEqual(SidewaysRow.split(element(.application, children: [page])).rows, [])
    var reading = ScreenReading()
    reading.add(element(.application, children: [page]), issues: [])
    XCTAssertEqual(reading.pastTheEdge.map(\.element.label), ["Wide"])
  }

  func testAPageThatGlidedOnIsAFailure() throws {
    try longList(at: 480).isNoFurther(than: 480, from: longList(at: 0), on: "list")
    for (place, words) in [(620.0, "620"), (2000, "too far to tell")] {
      XCTAssertThrowsError(try longList(at: place).isNoFurther(than: 480, from: longList(at: 0), on: "list")) {
        XCTAssertEqual(
          "\($0)", "the page was dragged 480 points and went \(words), so part of it may not have been read"
        )
      }
    }
  }

  func testAPageAtItsEndHasNotGlided() throws {
    // A row that was put back a point off, and nothing went up or down.
    try longList(at: 480, across: 1).isNoFurther(than: 480, from: longList(at: 480), on: "list")
  }

  func testWhatScrollsIsTheSheetWhileOneIsOpen() {
    let list = element(.collectionView, children: [])
    var sheet = element(.other, children: [element(.scrollView, children: [])])
    sheet.id = "sheet"
    var page = element(.other, children: [element(.scrollView, children: []), list])
    page.id = "screen.list"
    XCTAssertEqual(element(.application, children: [page]).scroller(of: "list"), list)
    XCTAssertEqual(element(.application, children: [page, sheet]).scroller(of: "list")?.type, .scrollView)
    XCTAssertNil(element(.application, children: [page]).scroller(of: "feed"))
    var whole = list
    whole.id = "screen.list"
    XCTAssertEqual(element(.application, children: [whole]).scroller(of: "list"), whole)
  }

  /// A list that has only the rows on screen, under a title that shrinks as it
  /// goes, with a tab bar over its end.
  private func longList(at offset: Double, across: Double = 0) -> ScreenElement {
    let text = { (label: String, across: Double, top: Double) in
      ScreenElement(type: .staticText, label: label, frame: CGRect(x: across, y: top, width: 300, height: 40))
    }
    let rows = (0 ..< 40).map { text("Row \($0)", across, Double($0) * 100 - offset) }
    let list = element(.collectionView, children: rows.filter { (0 ..< 800).contains($0.frame.minY) })
    var page = element(.other, children: [text("Closet", 0, offset > 0 ? 50 : 100), list])
    page.id = "screen.list"
    let bar = ScreenElement(type: .button, label: "Feed", frame: CGRect(x: 0, y: 750, width: 80, height: 50))
    return element(.application, children: [page, bar])
  }

  func testHowFarThePageGoesToShowARowWhole() {
    // The clock ends at 62, and the screen at 800.
    let open = OpenPart(of: element(.application, children: []))
    let way = { (top: Double, height: Double) in open.way(to: CGRect(x: 0, y: top, width: 400, height: height)) }
    XCTAssertEqual(way(200, 500), 0)
    XCTAssertEqual(way(400, 500), 108, "up, for what is cut off below")
    XCTAssertEqual(way(-20, 500), -90, "down, for what is cut off above")
    XCTAssertNil(way(100, 730), "never, for what is taller than the open part")
    let shows = { (top: Double) in open.shows(someOf: CGRect(x: 0, y: top, width: 400, height: 500)) }
    XCTAssertEqual([-500, -400, 700, 1300].map(shows), [false, true, true, false])
  }

  private func element(_ type: XCUIElement.ElementType, children: [ScreenElement]) -> ScreenElement {
    ScreenElement(type: type, frame: CGRect(x: 0, y: 0, width: 400, height: 800), children: children)
  }
}
