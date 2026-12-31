public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// The way out of a step, under its button: underlined words, and no ground.
public struct QuietButton: View {
  private let words: CopyKey
  private let action: () -> Void

  public init(_ words: CopyKey, action: @escaping () -> Void) {
    self.words = words
    self.action = action
  }

  public var body: some View {
    Button(action: action) {
      Text(verbatim: words.text)
        .underline()
        .lettered(TypeStep.small, .ink)
        .frame(maxWidth: .infinity, minHeight: Height.target)
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
  }
}

/// "All" and an arrow, over a row that shows only some of its list.
public struct AllButton: View {
  private let words: CopyKey
  private let list: String
  private let action: () -> Void

  /// `list` is what there is all of, for VoiceOver.
  public init(_ words: CopyKey, of list: String, action: @escaping () -> Void) {
    self.words = words
    self.list = list
    self.action = action
  }

  public var body: some View {
    Button(action: action) {
      HStack(spacing: Space.step1) {
        MonoText(Forms(words.text), .extraSmall)
        Icon(.forward, size: 12, beside: TypeStep.monoXs)
      }
      .frame(minWidth: Height.target, minHeight: Height.target, alignment: .trailing)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel([words.text, list].joined(separator: " "))
  }
}

public extension View {
  /// Done over a keyboard that has no return key (iOS-2 item 27).
  func keyboardDone(_ action: @escaping () -> Void) -> some View {
    toolbar {
      ToolbarItemGroup(placement: .keyboard) {
        Spacer()
        Button(CopyKey.action(.done).text, action: action)
      }
    }
  }

  /// Close, opposite the system's Back. A screen with no Back has it first.
  func closeOnBar(
    at place: ToolbarItemPlacement = .topBarTrailing, _ action: @escaping () -> Void
  ) -> some View {
    toolbar {
      ToolbarItem(placement: place) {
        IconButton(.close, label: .action(.close), action: action)
      }
    }
  }
}
