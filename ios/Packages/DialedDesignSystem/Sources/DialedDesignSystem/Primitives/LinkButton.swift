public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// Underlined words that do something quiet in the app. `WebLink` is the one
/// that opens the website.
public struct LinkButton: View {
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
        .frame(minWidth: Height.target, minHeight: Height.target)
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
  }
}
