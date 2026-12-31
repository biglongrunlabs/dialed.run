import UIKit
import XCTest

/// The harness's rules over elements made up here; the app is not launched.
final class HarnessRuleTests: XCTestCase {
  func testWhatChangesFromRunToRunIsReplaced() {
    XCTAssertEqual(normalised("text, Dec 22, 6:04 AM"), "text, :when, :when")
    XCTAssertEqual(normalised("cell, 15 minutes ago, id: run.01KCZ3YQ8N4T6V7W9X0ABCDEFG"), "cell, :when, id: run.:id")
    XCTAssertEqual(normalised("text, 8 miles on Tuesday"), "text, :n miles on :when")
    XCTAssertEqual(normalised("text, at 12:10 AM tomorrow, or now"), "text, at :when, or now")
    XCTAssertEqual(normalised("button, Save, id: closet.add"), "button, Save, id: closet.add")
  }

  func testViewportsThatOverlapMakeOneTranscript() {
    XCTAssertEqual(Transcript.merged([], ["a"]), ["a"])
    XCTAssertEqual(Transcript.merged(["bar", "a", "b"], ["bar", "b", "c"]), ["bar", "a", "b", "c"])
    XCTAssertEqual(Transcript.merged(["a", "tabs"], ["b", "tabs"]), ["a", "b", "tabs"])
  }

  func testATranscriptLeavesOutWhatSaysNothing() {
    let root = element(.application, children: [
      element(.other, children: [ScreenElement(type: .staticText, label: "Dialed")]),
      ScreenElement(type: .other, label: "Vertical scroll bar, 2 pages"),
      ScreenElement(type: .textField, value: "Trail", placeholder: "Name"),
      element(.button)
    ])
    XCTAssertEqual(
      Transcript.lines(of: root),
      ["text, Dialed", "text field, value: Trail, placeholder: Name", "button"]
    )
  }

  func testATextStylesSignatureIsNotInTheLine() {
    XCTAssertEqual(ScreenElement(type: .staticText, id: "dr|body|ink", label: "Dialed").line, "text, Dialed")
    XCTAssertEqual(ScreenElement(type: .button, id: "closet.add", label: "Add").line, "button, Add, id: closet.add")
  }

  func testADifferenceNamesTheLinesThatChanged() {
    var transcript = Transcript()
    transcript.add(element(.application, children: [ScreenElement(type: .staticText, label: "New")]))
    XCTAssertEqual(transcript.difference(from: "text, Old\n"), "- 1: text, Old\n+ 1: text, New\n")
    XCTAssertEqual(
      Transcript.atTheLargestText(
        "text field, Link, value: a.com, placeholder: https://\ntext field, Name, placeholder: Wait, id: name\n"
      ),
      "text field, Link, value: a.com\ntext field, Name, value: Wait, id: name\n"
    )
  }

  func testAControlUnder44PointsIsTooSmall() {
    XCTAssertEqual(smallest(element(.button, 44, 44)), 0)
    XCTAssertEqual(smallest(element(.button, 43.67, 44)), 0)
    XCTAssertEqual(smallest(element(.button, 43, 44)), 1)
    XCTAssertEqual(smallest(element(.link, 60, 20)), 1)
    XCTAssertEqual(smallest(element(.staticText, 10, 10)), 0)
  }

  func testAppleBarsAndPartsOfAControlAreExempt() {
    let small = element(.button, 20, 20)
    XCTAssertEqual(smallest(element(.navigationBar, 400, 44, children: [small])), 0)
    XCTAssertEqual(smallest(element(.tabBar, 400, 44, children: [small])), 0)
    XCTAssertEqual(smallest(element(.switch, 300, 44, children: [element(.switch, 60, 28)])), 0)
    XCTAssertEqual(smallest(element(.segmentedControl, 300, 44, children: [small])), 0)
    XCTAssertEqual(smallest(element(.cell, 300, 60, children: [small])), 1)
  }

  func testABaselineEntryCoversExactlyItsCount() {
    let issue = AuditIssue(type: "contrast", description: "Contrast nearly passed")
    func left(_ count: Int, of found: Int, state: String = "empty") -> [String] {
      let entry = AuditBaseline.Entry(
        screen: "feed", state: "empty", type: "contrast",
        description: "Contrast nearly passed", label: nil, count: count
      )
      return AuditBaseline(entries: [entry])
        .unmatched(Array(repeating: issue, count: found), screen: "feed", state: state).map(\.description)
    }
    XCTAssertEqual(left(2, of: 2), [])
    XCTAssertEqual(left(2, of: 1), ["Contrast nearly passed: the baseline says 2, found 1"])
    XCTAssertEqual(left(1, of: 2), ["Contrast nearly passed: the baseline says 1, found 2"])
    XCTAssertEqual(left(1, of: 1, state: "full"), ["Contrast nearly passed"])
  }

  func testOnlyTheWordmarksNameMayBeUnreadable() {
    func isAllowed(
      _ label: String?, type: String = "sufficientElementDescription",
      description: String = "Label not human-readable"
    ) -> Bool {
      AuditIssue(type: type, description: description, label: label).isTheWordmarksName
    }
    XCTAssertTrue(isAllowed("dialed.run"))
    XCTAssertFalse(isAllowed("dialed.run/closet"))
    XCTAssertFalse(isAllowed(nil))
    XCTAssertFalse(isAllowed("dialed.run", type: "contrast"))
    XCTAssertFalse(isAllowed("dialed.run", description: "Element has no description"))
  }

  func testAnIssueInTwoViewportsCountsOnce() {
    let issue = AuditIssue(type: "contrast", description: "Contrast failed", label: "Save")
    var reading = ScreenReading()
    reading.add(element(.application), issues: [issue])
    reading.add(element(.application), issues: [issue, issue])
    reading.add(element(.application), issues: [issue])
    XCTAssertEqual(reading.issues, [issue, issue])
  }

  func testLowContrastUnderABarCountsUntilTheControlPassesInFullView() {
    let bar = ScreenElement(type: .tabBar, frame: CGRect(x: 0, y: 720, width: 400, height: 80))
    let page = { (top: Double) in
      let edit = ScreenElement(type: .button, label: "Edit", frame: CGRect(x: 0, y: top, width: 400, height: 48))
      return self.element(.application, children: [edit, bar])
    }
    let issue = AuditIssue(type: "contrast", description: "Contrast failed", label: "Edit", id: "")
    XCTAssertTrue(OpenPart(of: page(700)).hides(CGRect(x: 0, y: 700, width: 400, height: 48)))
    XCTAssertTrue(OpenPart(of: page(40)).hides(CGRect(x: 0, y: 40, width: 400, height: 48)))
    XCTAssertFalse(OpenPart(of: page(300)).hides(CGRect(x: 0, y: 300, width: 400, height: 48)))
    var reading = ScreenReading()
    reading.add(page(700), issues: [], hidden: [issue])
    XCTAssertEqual(reading.issues, [issue])
    XCTAssertEqual(reading.cleared, [])
    reading.add(page(300), issues: [])
    XCTAssertEqual(reading.issues, [])
    XCTAssertEqual(reading.cleared, [issue])
    var failing = ScreenReading()
    failing.add(page(700), issues: [], hidden: [issue])
    failing.add(page(300), issues: [issue])
    XCTAssertEqual(failing.issues, [issue, issue])
  }

  /// It covers the page, and nothing covers it: it is measured like any text.
  func testLogARunIsNotUnderItself() {
    let bar = ScreenElement(type: .tabBar, frame: CGRect(x: 0, y: 790, width: 400, height: 80))
    let place = CGRect(x: 20, y: 735, width: 360, height: 48)
    let words = CGRect(x: 180, y: 750, width: 74, height: 20)
    let logRun = ScreenElement(type: .button, label: "Log a run", frame: place)
    let onTheBar = OpenPart(of: element(.application, children: [logRun, bar]))
    XCTAssertFalse(onTheBar.hides(place, label: "Log a run"))
    XCTAssertFalse(onTheBar.hides(words, label: "Log a run"))
    XCTAssertTrue(onTheBar.hides(words, label: "Edit"), "the page's own text, under it")
    XCTAssertTrue(onTheBar.hides(CGRect(x: 20, y: 700, width: 360, height: 48), label: "Log a run"), "one in the page")
  }

  func testTextUnderASheetAtHalfHeightCountsUntilTheSheetAndThePagePassWithoutIt() {
    let handle = ScreenElement(
      type: .button, label: "Sheet Grabber", frame: CGRect(x: 160, y: 400, width: 76, height: 25)
    )
    let sheet = { (inset: Double) in
      ScreenElement(type: .other, id: "sheet", frame: CGRect(x: inset, y: 400, width: 400 - inset * 2, height: 400))
    }
    let half = element(.application, children: [handle, sheet(8)])
    let full = element(.application, children: [sheet(0)])
    let issue = AuditIssue(type: "elementDetection", description: "Potentially inaccessible text")
    let raised = { (top: Double?, isNamed: Bool) in
      Raised(issue: issue, frame: top.map { CGRect(x: 20, y: $0, width: 100, height: 20) }, isNamed: isNamed)
    }
    let isBehind = { (each: Raised, root: ScreenElement) in ScreenReading.behind([each], in: root) == [each] }
    XCTAssertTrue(isBehind(raised(nil, false), half))
    XCTAssertTrue(isBehind(raised(100, true), half))
    XCTAssertFalse(isBehind(raised(500, true), half), "in the sheet")
    XCTAssertFalse(isBehind(raised(390, true), half), "partly in the sheet")
    XCTAssertFalse(isBehind(raised(nil, true), half), "named, and gone")
    XCTAssertFalse(isBehind(raised(nil, false), full), "at full height")
    XCTAssertFalse(isBehind(raised(nil, false), element(.application, children: [sheet(8)])), "one height only")
    let low = AuditIssue(type: "contrast", description: "Contrast failed")
    XCTAssertFalse(isBehind(Raised(issue: low, frame: nil, isNamed: false), half), "not text")

    let left = { (page: PageBehind?, atFull: [[AuditIssue]]) in
      var reading = ScreenReading(over: page)
      reading.add(half, issues: [], behind: [issue, issue])
      atFull.forEach { reading.add(full, issues: $0) }
      XCTAssertEqual(reading.clearedBehind.count, reading.issues.isEmpty ? 2 : 0)
      return reading.issues.count
    }
    let clean = PageBehind(isClean: true)
    XCTAssertEqual(left(clean, [[]]), 0)
    XCTAssertEqual(left(clean, []), 2, "never at full height")
    XCTAssertEqual(left(PageBehind(isClean: false), [[]]), 2, "the page's own fault")
    XCTAssertEqual(left(nil, [[]]), 2, "the page was not read")
    XCTAssertEqual(left(clean, [[issue], []]), 3, "the sheet's own fault")
  }

  func testAControlMayBeSmallerOnlyInASheetAtHalfHeight() {
    let small = ScreenElement(type: .button, label: "Close", frame: CGRect(x: 20, y: 500, width: 42, height: 42))
    let handle = ScreenElement(
      type: .button, label: "Sheet Grabber", frame: CGRect(x: 160, y: 400, width: 76, height: 25)
    )
    let sheet = { (inset: Double) in
      ScreenElement(
        type: .other, id: "sheet", frame: CGRect(x: inset, y: 400, width: 400 - inset * 2, height: 400),
        children: [small]
      )
    }
    let count = { (children: [ScreenElement]) in
      TargetWalk.tooSmall(in: self.element(.application, children: children)).count
    }
    XCTAssertEqual(count([handle, sheet(8)]), 0)
    XCTAssertEqual(count([handle, sheet(0)]), 1, "at full height")
    XCTAssertEqual(count([sheet(8)]), 1, "a sheet that can't be resized")
    XCTAssertEqual(count([small]), 1)
  }

  func testWhatCrossesTheSideOrIsNeverReachedIsNamed() {
    var reading = ScreenReading()
    let wide = ScreenElement(type: .staticText, label: "Wide", frame: CGRect(x: 0, y: 0, width: 500, height: 40))
    let below = ScreenElement(type: .button, label: "Below", frame: CGRect(x: 0, y: 900, width: 60, height: 60))
    reading.add(element(.application, 400, 800, children: [wide, below]), issues: [])
    XCTAssertEqual(reading.pastTheEdge.map(\.element.label), ["Wide"])
    XCTAssertEqual(reading.neverReached, ["button, Below"])
    var seen = below
    seen.frame.origin.y = 700
    reading.add(element(.application, 400, 800, children: [seen]), issues: [])
    XCTAssertEqual(reading.neverReached, [])
  }

  func testOnlyTheCategoryPagesSearchFieldMayBe38Tall() {
    let count = { (id: String, field: ScreenElement) in
      let page = ScreenElement(
        type: .scrollView, id: id, frame: CGRect(x: 0, y: 0, width: 400, height: 800), children: [field]
      )
      return self.smallest(page)
    }
    let field = { (label: String, width: Double, height: Double) in
      ScreenElement(type: .searchField, label: label, frame: CGRect(x: 20, y: 100, width: width, height: height))
    }
    XCTAssertEqual(count("screen.kitCategory", field("Search", 336, 38)), 0)
    XCTAssertEqual(count("screen.kitCategory", field("Search", 336, 36)), 1, "smaller than Apple draws it")
    XCTAssertEqual(count("screen.kitCategory", field("Search", 38, 38)), 1, "too narrow")
    XCTAssertEqual(count("screen.kitCategory", field("Name", 336, 38)), 1, "another field")
    XCTAssertEqual(count("screen.kitCategory", element(.button, 336, 38)), 1, "a button")
    XCTAssertEqual(count("screen.closet", field("Search", 336, 38)), 1, "another page")
  }

  @MainActor
  func testADarkPageIsToldFromALightOne() {
    let page = { (ground: UIColor) in
      UIGraphicsImageRenderer(size: CGSize(width: 40, height: 80)).image { context in
        ground.setFill()
        context.fill(CGRect(x: 0, y: 0, width: 40, height: 80))
      }
    }
    XCTAssertEqual(RunOptions.appearance(of: page(UIColor(white: 0.05, alpha: 1))), "dark")
    XCTAssertEqual(RunOptions.appearance(of: page(UIColor(white: 0.95, alpha: 1))), "light")
  }

  private func element(
    _ type: XCUIElement.ElementType, _ width: Double = 400, _ height: Double = 800, children: [ScreenElement] = []
  ) -> ScreenElement {
    ScreenElement(type: type, frame: CGRect(x: 0, y: 0, width: width, height: height), children: children)
  }

  private func smallest(_ child: ScreenElement) -> Int {
    TargetWalk.tooSmall(in: element(.application, children: [child])).count
  }
}
