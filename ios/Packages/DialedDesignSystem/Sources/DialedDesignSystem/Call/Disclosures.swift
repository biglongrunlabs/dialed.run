public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// A question whose answer shows once it is pressed.
public struct Disclosure: Identifiable, Sendable {
  public let id: String
  let question: String
  let answer: String

  public init(id: String, _ question: String, answer: String) {
    self.id = id
    self.question = question
    self.answer = answer
  }
}

/// Questions under a heading, one open at a time. Past the third they wait
/// behind "2 more", which goes once it is pressed; VoiceOver then moves to the
/// first one it showed.
public struct Disclosures: View {
  private static let shownFirst = 3

  private let title: CopyKey
  private let rows: [Disclosure]
  private let more: (Int) -> Forms
  @State private var open: String?
  @State private var isUnfolded = false
  @AccessibilityFocusState private var focus: String?

  /// `more` is the words for how many are left.
  public init(_ title: CopyKey, _ rows: [Disclosure], more: @escaping (Int) -> Forms) {
    self.title = title
    self.rows = rows
    self.more = more
  }

  public var body: some View {
    if !rows.isEmpty {
      VStack(alignment: .leading, spacing: Space.step2) {
        Heading(title, .kicker)
        ForEach(isUnfolded ? rows : Array(rows.prefix(Self.shownFirst))) { row in
          Rule()
          DisclosureRow(row: row, isOpen: open == row.id) {
            open = open == row.id ? nil : row.id
          }
          .accessibilityFocused($focus, equals: row.id)
        }
        if !isUnfolded, let first = rows.dropFirst(Self.shownFirst).first {
          Rule()
          rest(from: first)
        }
      }
    }
  }

  private func rest(from first: Disclosure) -> some View {
    let words = more(rows.count - Self.shownFirst)
    return Button {
      isUnfolded = true
      focus = first.id
    } label: {
      Text(verbatim: words.shown)
        .underline()
        .lettered(TypeStep.small, .ink, .semibold)
        .frame(maxWidth: .infinity, minHeight: Height.target, alignment: .leading)
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(words.said)
  }
}

private struct DisclosureRow: View {
  let row: Disclosure
  let isOpen: Bool
  let toggle: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Button(action: toggle) {
        HStack(spacing: Space.step3) {
          Text(verbatim: row.question)
            .lettered(TypeStep.body, .ink, .semibold)
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
          Text(verbatim: isOpen ? "\u{2212}" : "+")
            .lettered(TypeStep.monoMd, .ink)
            .accessibilityHidden(true)
        }
        .frame(minHeight: Height.target)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityExpandedState(isOpen)
      if isOpen {
        Text(verbatim: row.answer)
          .lettered(TypeStep.small, .quiet)
          .multilineTextAlignment(.leading)
          .padding(.bottom, Space.step3)
      }
    }
  }
}

private extension View {
  func accessibilityExpandedState(_ isOpen: Bool) -> some View {
    accessibilityValue(CopyKey.action(isOpen ? .expanded : .collapsed).text)
  }
}
