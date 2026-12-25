/// The words of "Check the blur", which are the website's (iOS-2 item 10b).
public enum BlurCopy: String, CaseIterable, Sendable {
  case title = "Check the blur"
  case blurFaces = "Blur faces"
  case onDevice = "Happens on your device, before upload."
  case checking = "Checking this photo"
  case photo = "Outfit photo."
  case photoToTap = "Outfit photo. Tap a spot to blur it."
  case tapToBlur = "Tap to blur"
  case byArea = "Blur by area"
  case byAreaHint = "Blur by area. Ink = blurred."
  case use = "Use this photo"
  case pickAnother = "Pick another"
  case discardQuestion = "Discard this photo?"

  // What came of looking for faces, and of the runner's own taps.
  case foundNothing = "Auto-blur found nothing to cover. Tap the photo or a cell to blur an area."
  case couldNotLook = "Auto-blur couldn't check this photo. Tap anything you want covered."
  case nothingNow = "Nothing is covered now. Tap the photo or a cell to blur an area."
  case off = "Faces won't be blurred. Anyone in this photo can be recognised."
  case autoCovered = "Auto-blur covered {areas}."
  case toChange = "Tap the photo or a cell to change it."
  case youCovered = "You covered {areas}."
  case youCoveredMore = "You covered {count} more."
  case toUndo = "Tap one to undo."

  // Why there is no photo to use.
  case notPrepared = "This photo couldn't be prepared. Pick another photo."
  case notWithoutBlur = "This photo couldn't be prepared without blur. Turn blur on, or pick another photo."

  // The ninths of the photo.
  case topLeft = "Blur top-left"
  case top = "Blur top"
  case topRight = "Blur top-right"
  case left = "Blur left"
  case middle = "Blur middle"
  case right = "Blur right"
  case bottomLeft = "Blur bottom-left"
  case bottom = "Blur bottom"
  case bottomRight = "Blur bottom-right"
}

private extension BlurCopy {
  /// In the order of `BlurCell`: row by row, from the top left.
  static let cells: [BlurCopy] = [
    .topLeft, .top, .topRight, .left, .middle, .right, .bottomLeft, .bottom, .bottomRight
  ]
}

public extension CopyKey {
  static func blur(_ words: BlurCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }

  /// The name of a cell, which says where it is.
  static func blurCell(_ cell: BlurCell) -> CopyKey {
    blur(BlurCopy.cells[cell.rawValue])
  }

  /// What is covered, and by whom. `found` is how many faces the detector
  /// found, whatever the runner has uncovered since, and nothing where it could
  /// not look. It never says there are no faces: only that none was found.
  static func blurSummary(found: Int?, faces: Int, tapped: Int) -> String {
    let claim = faces > 0 ? blur(.autoCovered).text(areas: faces) : nil
    if tapped > 0 {
      let yours = claim == nil
        ? blur(.youCovered).text(areas: tapped) : blur(.youCoveredMore).text(tapped)
      return [claim, yours, blur(.toUndo).text].compactMap(\.self).joined(separator: " ")
    }
    guard let found else { return blur(.couldNotLook).text }
    if let claim {
      return "\(claim) \(blur(.toChange).text)"
    }
    return blur(found > 0 ? .nothingNow : .foundNothing).text
  }

  private func text(areas count: Int) -> String {
    text.replacing("{areas}", with: Wording.counted(count, "area"))
  }
}
