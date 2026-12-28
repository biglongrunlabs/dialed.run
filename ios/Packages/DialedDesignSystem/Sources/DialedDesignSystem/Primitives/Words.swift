public import DialedDesignCore
public import DialedDomain
public import SwiftUI

/// A sentence, or a name: anything that is not a heading or a measured value.
/// It wraps, and is never cut short.
public struct Words: View {
  private let words: Forms
  private let step: TypeStep
  private let role: Role

  public init(_ key: CopyKey, _ step: TypeStep = .body, in role: Role = .ink) {
    self.init(Forms(key.text), step, in: role)
  }

  /// Words that are not fixed copy, such as what a label says.
  public init(_ words: Forms, _ step: TypeStep = .body, in role: Role = .ink) {
    self.words = words
    self.step = step
    self.role = role
  }

  public var body: some View {
    Text(verbatim: words.shown)
      .lettered(step, role)
      .multilineTextAlignment(.leading)
      .accessibilityLabel(words.said)
  }
}
