public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// The screen's one heading where it is an answer and not a title: the verb over
/// a kit. A tag over it says what the answer rests on, and is part of it.
public struct Headline: View {
  public enum Tag: Equatable, Sendable {
    /// The app telling the runner something: hi-viz on ink.
    case strong(String)
    case outlined(String)
  }

  private let words: String
  private let tag: Tag?
  private let said: String

  /// `said` is the tag and the words, with the break between them voiced.
  public init(_ words: String, tag: Tag? = nil, said: String) {
    self.words = words
    self.tag = tag
    self.said = said
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      switch tag {
      case nil: EmptyView()
      case let .strong(tag): Stamp(tag, in: Role.hivizText).ground(.ink, in: Rectangle())
      case let .outlined(tag): Stamp(tag, in: .ink).boxed()
      }
      Text(verbatim: words)
        .textCase(.uppercase)
        .lettered(TypeStep.display, .ink)
        .multilineTextAlignment(.leading)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(said)
    .accessibilityAddTraits(.isHeader)
    .accessibilityHeading(.h1)
  }
}

/// One line of measures in a box that hugs it, such as how sure a Call is.
public struct BoxedLine: View {
  private let line: Forms

  public init(_ line: Forms) {
    self.line = line
  }

  public var body: some View {
    MonoText(line, .extraSmall)
      .stamped()
      .boxed()
  }
}

private struct Stamp: View {
  private let words: String
  private let role: Role

  init(_ words: String, in role: Role) {
    self.words = words
    self.role = role
  }

  var body: some View {
    MonoText(Forms(words), .extraSmall, in: role).stamped()
  }
}

private extension View {
  func stamped() -> some View {
    padding(.horizontal, Space.step2).padding(.vertical, Space.step1)
  }

  func boxed() -> some View {
    overlay { Rectangle().strokeBorder(.role(.ink)).allowsHitTesting(false) }
  }
}
