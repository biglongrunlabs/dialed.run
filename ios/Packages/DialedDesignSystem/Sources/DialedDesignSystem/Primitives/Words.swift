public import DialedDesignCore
public import DialedDomain
public import SwiftUI

/// A sentence, or a name: anything that is not a heading or a measured value.
/// It wraps, and is never cut short.
public struct Words: View {
  private let words: Forms
  private let step: TypeStep
  private let role: Role
  private let isStrong: Bool

  public init(_ key: CopyKey, _ step: TypeStep = .body, in role: Role = .ink) {
    self.init(Forms(key.text), step, in: role)
  }

  /// Words that are not fixed copy, such as a garment's name. `isStrong` sets
  /// them semibold.
  public init(
    _ words: Forms, _ step: TypeStep = .body, in role: Role = .ink, isStrong: Bool = false
  ) {
    self.words = words
    self.step = step
    self.role = role
    self.isStrong = isStrong
  }

  public var body: some View {
    Text(verbatim: words.shown)
      .lettered(step, role, isStrong ? .semibold : .regular)
      .multilineTextAlignment(.leading)
      .accessibilityLabel(words.said)
  }
}

/// Short words that run on in one sentence, some of them quieter than the
/// rest. A dot is drawn between two, and a comma said.
public struct WordLine: View {
  public struct Part: Sendable {
    let words: Forms
    let role: Role

    public init(_ words: Forms, in role: Role = .ink) {
      self.words = words
      self.role = role
    }
  }

  @Environment(\.surface) private var surface
  private let parts: [Part]

  public init(_ parts: [Part]) {
    self.parts = parts
  }

  public var body: some View {
    Text(drawn)
      .lettered(.body, .ink)
      .multilineTextAlignment(.leading)
      .accessibilityLabel(Forms(joining: parts.map(\.words)).said)
  }

  private var drawn: AttributedString {
    let dot = coloured(" · ", in: .ink)
    return parts.enumerated().reduce(into: AttributedString()) { line, part in
      if part.offset > 0 {
        line += dot
      }
      line += coloured(part.element.words.shown, in: part.element.role)
    }
  }

  private func coloured(_ words: String, in role: Role) -> AttributedString {
    var words = AttributedString(words)
    words.foregroundColor = Color(surface.color(role).resolved)
    return words
  }
}
