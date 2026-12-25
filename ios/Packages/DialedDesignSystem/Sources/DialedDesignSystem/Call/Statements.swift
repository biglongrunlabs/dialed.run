public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// The count toward the first Call. The number and what it counts are the
/// screen's one heading.
public struct CountCard: View {
  private let title: String
  private let count: Int
  private let noun: String
  private let progress: String
  private let note: CopyKey?

  public init(
    _ title: String, count: Int, noun: String, progress: String, note: CopyKey? = nil
  ) {
    self.title = title
    self.count = count
    self.noun = noun
    self.progress = progress
    self.note = note
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step3) {
      MonoText(Forms(title), .extraSmall, in: .accentInk)
      ViewThatFits(in: .horizontal) {
        HStack(alignment: .firstTextBaseline, spacing: Space.step2) { heading }
        VStack(alignment: .leading, spacing: 0) { heading }
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(said)
      .accessibilityAddTraits(.isHeader)
      .accessibilityHeading(.h1)
      MonoText(Forms(progress), .extraSmall, in: .accentInk)
      if let note {
        Words(note, in: .accentInk)
      }
    }
    .padding(Space.step5)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(.role(.failure), in: .rect(cornerRadius: Radius.card))
  }

  private var number: String {
    "\(count)"
  }

  private var said: String {
    "\(number) \(noun)"
  }

  @ViewBuilder private var heading: some View {
    Text(verbatim: number).lettered(TypeStep.display, .accentInk)
    Text(verbatim: noun).lettered(TypeStep.lead, .accentInk, .bold)
  }
}

/// The app telling the runner something, in a sentence or two of its own.
public struct Statement: View {
  public enum Tone: CaseIterable, Sendable {
    /// Ink on hi-viz.
    case bright
    /// Hi-viz on ink: whose runs a Call leans on.
    case dark
  }

  private let words: Forms
  private let tone: Tone

  public init(_ words: Forms, _ tone: Tone) {
    self.words = words
    self.tone = tone
  }

  public var body: some View {
    switch tone {
    case .bright: sentence(in: .accentInk).background(.role(.failure))
    case .dark: sentence(in: Role.hivizText).ground(.ink, in: Rectangle())
    }
  }

  private func sentence(in role: Role) -> some View {
    Text(verbatim: words.shown)
      .lettered(TypeStep.body, role)
      .multilineTextAlignment(.leading)
      .accessibilityLabel(words.said)
      .padding(Space.step4)
      .frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// What other runners did in the same conditions, on teal, over the weather's
/// credit.
public struct RunnersBand: View {
  private let title: CopyKey
  private let line: Forms

  public init(_ title: CopyKey, _ line: Forms) {
    self.title = title
    self.line = line
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      VStack(alignment: .leading, spacing: Space.step1) {
        MonoText(Forms(title.text), .extraSmall, in: .accentInk)
          .accessibilityAddTraits(.isHeader)
          .accessibilityHeading(.h2)
        MonoText(line, .small, in: .accentInk)
      }
      .padding(.horizontal, Space.step5)
      .padding(.vertical, Space.step4)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(.role(.teal), in: .rect(cornerRadius: Radius.card))
      WeatherCredit()
    }
  }
}
