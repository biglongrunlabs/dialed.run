import XCTest

/// What a transcript leaves out by name, and how a recorded one reads at the
/// largest text size. The app is not launched.
final class TranscriptRuleTests: XCTestCase {
  func testATranscriptLeavesOutTwoPartsOfApplesAndKeepsOurs() {
    let root = ScreenElement(type: .application, children: [
      ScreenElement(type: .image, id: "AdditionalDimmingOverlay"),
      ScreenElement(type: .toolbar, id: "Toolbar", label: "Toolbar"),
      ScreenElement(type: .image, id: "AdditionalDimmingOverlay", label: "Trail"),
      ScreenElement(type: .button, id: "AdditionalDimmingOverlay"),
      ScreenElement(type: .image, id: "photo"),
      ScreenElement(type: .toolbar, id: "Toolbar", label: "Sort"),
      ScreenElement(type: .toolbar, id: "closet.tools", label: "Toolbar"),
      ScreenElement(type: .button, id: "Toolbar", label: "Toolbar")
    ])
    XCTAssertEqual(Transcript.lines(of: root), [
      "image, Trail, id: AdditionalDimmingOverlay", "button, id: AdditionalDimmingOverlay", "image, id: photo",
      "toolbar, Sort, id: Toolbar", "toolbar, Toolbar, id: closet.tools", "button, Toolbar, id: Toolbar"
    ])
  }

  func testAtTheLargestTextOnlyOurOwnFieldsSayTheirPromptAsTheirValue() {
    let search = "search field, Search, placeholder: Search\nsearch field, Search, value: Tee, placeholder: Search\n"
    XCTAssertEqual(Transcript.atTheLargestText(search), search)
    XCTAssertEqual(
      Transcript.atTheLargestText("\(search)text field, Search, placeholder: Wait\n"),
      "\(search)text field, Search, value: Wait\n"
    )
  }
}
