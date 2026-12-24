public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// One row of `ChoiceRows`.
public struct RowChoice<Value: Hashable>: Identifiable {
  public let id: Value
  let words: CopyKey
  let note: String?
  let isOffered: Bool

  /// `note` is what the answer comes to, or why it is not offered.
  public init(_ value: Value, _ words: CopyKey, note: String? = nil, isOffered: Bool = true) {
    id = value
    self.words = words
    self.note = note
    self.isOffered = isOffered
  }
}

/// Answers one to a row, each with what it comes to at the end. A row can hold
/// a control of its own there.
public struct ChoiceRows<Value: Hashable, Aside: View>: View {
  private let label: CopyKey
  private let choices: [RowChoice<Value>]
  private let aside: (Value) -> Aside
  @Binding private var picked: Value

  public init(
    _ label: CopyKey, _ choices: [RowChoice<Value>], picked: Binding<Value>,
    @ViewBuilder aside: @escaping (Value) -> Aside
  ) {
    self.label = label
    self.choices = choices
    self.aside = aside
    _picked = picked
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Rule()
      ForEach(choices) { choice in
        SideBySide(alignment: .center) {
          ChoiceRow(choice: choice, isPicked: picked == choice.id) { picked = choice.id }
        } trailing: {
          aside(choice.id)
        }
        Rule()
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(label.text)
  }
}

private struct ChoiceRow<Value: Hashable>: View {
  let choice: RowChoice<Value>
  let isPicked: Bool
  let pick: () -> Void

  var body: some View {
    Button(action: pick) {
      HStack(spacing: Space.step3) {
        mark
        Text(verbatim: choice.words.text)
          .lettered(TypeStep.body, choice.isOffered ? .ink : .muted, isPicked ? .bold : .regular)
          .multilineTextAlignment(.leading)
        if let note = choice.note {
          MonoText(Forms(note), .extraSmall, in: .muted)
        }
      }
      .frame(minHeight: Height.control)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .disabled(!choice.isOffered)
    .flips(with: isPicked)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(isPicked ? [.isButton, .isSelected] : .isButton)
  }

  /// A ring, with a dot in it once it is picked.
  private var mark: some View {
    Circle()
      .strokeBorder(.role(choice.isOffered ? .ink : .muted))
      .overlay { Circle().fill(.role(.ink)).padding(Space.step1).opacity(isPicked ? 1 : 0) }
      .frame(width: Space.step5, height: Space.step5)
      .accessibilityHidden(true)
  }
}
