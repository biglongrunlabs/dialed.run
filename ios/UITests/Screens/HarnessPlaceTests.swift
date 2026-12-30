import XCTest

/// Where the page was when the audit raised something, over elements made up
/// here; the app is not launched.
final class HarnessPlaceTests: XCTestCase {
  func testAnIssueSaysWhereThePageWasEachTimeItWasRaised() {
    let scrolled = { (top: Double) in
      let texts = [("Size", top), ("Colorway", top + 60)].map { label, start in
        ScreenElement(type: .staticText, label: label, frame: CGRect(x: 0, y: start, width: 400, height: 20))
      }
      return self.page(texts)
    }
    let unnamed = AuditIssue(type: "elementDetection", description: "Potentially inaccessible text")
    let low = AuditIssue(type: "contrast", description: "Contrast failed", label: "Colorway")
    var reading = ScreenReading()
    reading.add(scrolled(100), issues: [])
    reading.add(scrolled(50), issues: [unnamed, unnamed], hidden: [low])
    reading.add(scrolled(30), issues: [], behind: [unnamed])
    reading.add(page([]), issues: [low])
    let cut = "view 2, \"Size\" at 50, covered: \"Size\""
    XCTAssertEqual(reading.places(of: unnamed), [cut, cut, "view 3, \"Colorway\" at 90, covered: \"Size\""])
    XCTAssertEqual(reading.places(of: low), [cut, "view 4, no text"])
    XCTAssertNil(reading.places(of: AuditIssue(type: "trait", description: "never raised")))
  }

  func testAPlaceNamesWhatABarTheClockOrAButtonIsOver() {
    let text = { (label: String, left: Double, top: Double) in
      ScreenElement(type: .staticText, label: label, frame: CGRect(x: left, y: top, width: 100, height: 20))
    }
    let tab = ScreenElement(type: .button, label: "Feed", frame: CGRect(x: 0, y: 720, width: 100, height: 80))
    let bar = ScreenElement(type: .tabBar, frame: CGRect(x: 0, y: 720, width: 400, height: 80), children: [tab])
    let cross = ScreenElement(type: .image, label: "Close", frame: CGRect(x: 350, y: 80, width: 24, height: 24))
    let close = ScreenElement(
      type: .button, label: "Close", frame: CGRect(x: 340, y: 70, width: 44, height: 44), children: [cross]
    )
    let inside = ScreenElement(type: .staticText, label: "7", frame: CGRect(x: 355, y: 82, width: 10, height: 12))
    let words = ScreenElement(type: .staticText, label: "Save it", frame: CGRect(x: 30, y: 405, width: 60, height: 20))
    let save = ScreenElement(
      type: .button, label: "Save", frame: CGRect(x: 20, y: 400, width: 100, height: 48), children: [words]
    )
    let root = page([
      text("Showing 5 of 7", 20, 30), text("Tops", 20, 80), text("All", 290, 80), text("Tee", 20, 300),
      text("Jacket", 20, 710), text("Below the screen", 20, 900), inside, close, save, text("Under Save", 90, 430), bar
    ])
    XCTAssertEqual(
      OpenPart(of: root).place(of: root),
      "\"7\" at 82, covered: \"Showing 5 of 7\", \"All\", \"Jacket\", \"7\", \"Under Save\""
    )
  }

  func testWhatNoStopShowedAllOfIsNamed() {
    // The open part is from 62, where the clock ends, to 720, where the bar starts.
    let stop = { (offset: Double) in
      let tile = { (label: String, top: Double, height: Double) in
        ScreenElement(type: .button, label: label, frame: CGRect(x: 0, y: top - offset, width: 180, height: height))
      }
      let tab = ScreenElement(type: .button, label: "Feed", frame: CGRect(x: 0, y: 720, width: 100, height: 80))
      let bar = ScreenElement(type: .tabBar, frame: CGRect(x: 0, y: 720, width: 400, height: 80), children: [tab])
      return self.page([tile("Whole", 100, 200), tile("Tee", 520, 240), tile("Tall", 420, 700), bar])
    }
    var below = ScreenReading()
    below.add(stop(500), issues: [])
    XCTAssertEqual(below.whole.unseen, 1, "Whole, which ends above the screen")
    var reading = ScreenReading()
    reading.add(stop(0), issues: [])
    reading.add(stop(500), issues: [])
    XCTAssertEqual(reading.whole.unseen, 0)
    XCTAssertEqual(reading.whole.never.map(\.element.label), ["Tall", "Tee"])
    XCTAssertEqual(reading.whole.never.map(\.seen), [558, 200])
    reading.add(stop(400), issues: [])
    XCTAssertEqual(reading.whole.never.map(\.element.label), ["Tall"], "taller than the open part")
  }

  private func page(_ children: [ScreenElement]) -> ScreenElement {
    ScreenElement(
      type: .application, label: "dialed.run", frame: CGRect(x: 0, y: 0, width: 400, height: 800), children: children
    )
  }
}
