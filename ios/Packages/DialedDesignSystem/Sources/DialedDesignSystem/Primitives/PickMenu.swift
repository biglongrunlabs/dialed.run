public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// One of a few answers that is always picked, from the system's own menu,
/// with its label on the same line: "Sort: Group".
public struct PickMenu<Value: Hashable>: View {
  private let label: CopyKey
  private let choices: [Choice<Value>]
  @Binding private var picked: Value

  public init(_ label: CopyKey, _ choices: [Choice<Value>], picked: Binding<Value>) {
    self.label = label
    self.choices = choices
    _picked = picked
  }

  public var body: some View {
    Menu {
      Picker(label.text, selection: $picked) {
        ForEach(choices) { choice in
          Text(verbatim: choice.words.shown).tag(choice.id)
        }
      }
      .pickerStyle(.inline)
      .labelsHidden()
    } label: {
      HStack(spacing: Space.step2) {
        MonoText(Forms("\(label.text):"), .extraSmall, in: Role.label)
        Text(verbatim: words?.shown ?? "").lettered(TypeStep.small, .ink, .semibold)
        // The set has no arrow down.
        Icon(.forward, size: 12, beside: TypeStep.small)
          .rotationEffect(.degrees(90))
          .foregroundStyle(.role(.muted))
      }
      .frame(minHeight: Height.target)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label.text)
    .accessibilityValue(words?.said ?? "")
  }

  private var words: Forms? {
    choices.first { $0.id == picked }?.words
  }
}
