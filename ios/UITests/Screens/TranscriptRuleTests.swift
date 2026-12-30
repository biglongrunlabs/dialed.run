import XCTest

/// What a transcript leaves out by name. The app is not launched.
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
}
