public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// Words that do something in the app. A `WebLink` opens the website.
public struct TextButton: View {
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
        .lettered(TypeStep.small, .ink, .semibold)
        .multilineTextAlignment(.leading)
        .frame(minHeight: Height.target)
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
  }
}
