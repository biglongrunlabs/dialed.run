public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// Work that goes on by itself, in the brackets of every wait: `[ READING ]`.
public struct WorkingMark: View {
  private let words: CopyKey

  public init(_ words: CopyKey) {
    self.words = words
  }

  public var body: some View {
    HStack(spacing: Space.step1) {
      bracket("[")
      MonoText(Forms(words.text), .extraSmall)
      bracket("]")
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(words.text)
    // Words to read, and nothing to press.
    .accessibilityAddTraits(.isStaticText)
  }

  private func bracket(_ side: String) -> some View {
    MonoText(Forms(side), .extraSmall).breathes()
  }
}
