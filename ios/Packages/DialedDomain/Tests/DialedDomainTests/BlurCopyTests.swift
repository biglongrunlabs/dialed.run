import DialedDomain
import Testing

/// The sentences are `blurSummary`'s in `src/modules/safety/blur/regions.ts`.
struct BlurCopyTests {
  @Test(arguments: [
    (0, 0, 0, "Auto-blur found nothing to cover. Tap the photo or a cell to blur an area."),
    (1, 1, 0, "Auto-blur covered 1 area. Tap the photo or a cell to change it."),
    (3, 2, 0, "Auto-blur covered 2 areas. Tap the photo or a cell to change it."),
    (2, 0, 0, "Nothing is covered now. Tap the photo or a cell to blur an area."),
    (2, 2, 1, "Auto-blur covered 2 areas. You covered 1 more. Tap one to undo."),
    (0, 0, 1, "You covered 1 area. Tap one to undo."),
    (2, 0, 2, "You covered 2 areas. Tap one to undo.")
  ])
  func `after a look it says what is covered`(
    found: Int, faces: Int, tapped: Int, sentence: String
  ) {
    #expect(CopyKey.blurSummary(found: found, faces: faces, tapped: tapped) == sentence)
  }

  @Test(arguments: [
    (0, 0, "Auto-blur couldn't check this photo. Tap anything you want covered."),
    (1, 0, "Auto-blur couldn't check this photo. Tap anything you want covered."),
    (0, 2, "You covered 2 areas. Tap one to undo.")
  ])
  func `without a look it never says none was found`(faces: Int, tapped: Int, sentence: String) {
    #expect(CopyKey.blurSummary(found: nil, faces: faces, tapped: tapped) == sentence)
  }

  @Test func `each cell is named by where it is`() {
    #expect(BlurCell.allCases.map { CopyKey.blurCell($0).text } == [
      "Blur top-left", "Blur top", "Blur top-right", "Blur left", "Blur middle", "Blur right",
      "Blur bottom-left", "Blur bottom", "Blur bottom-right"
    ])
  }
}
