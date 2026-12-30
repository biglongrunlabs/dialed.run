public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// One thing to do, by its words: a line of a menu or a button of an alert.
public struct MenuAction {
  let words: CopyKey
  let run: () -> Void

  public init(_ words: CopyKey, run: @escaping () -> Void) {
    self.words = words
    self.run = run
  }
}

/// A button in one of a form's tones that opens the system's own menu.
public struct MenuButton: View {
  private let words: CopyKey
  private let tone: ButtonTone
  private let actions: [MenuAction]

  public init(_ words: CopyKey, _ tone: ButtonTone, _ actions: [MenuAction]) {
    self.words = words
    self.tone = tone
    self.actions = actions
  }

  public var body: some View {
    Menu {
      ForEach(actions, id: \.words.text) { action in
        Button(action.words.text, action: action.run)
      }
    } label: {
      Text(verbatim: tone.step.drawn(words.text)).accessibilityLabel(words.text)
    }
    .menuStyle(.button)
    .buttonStyle(ToneStyle(tone: tone))
  }
}
