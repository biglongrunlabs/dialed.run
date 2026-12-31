public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// One answer that is on or off by itself.
public struct ToggleChip: View {
  private let words: Forms
  private let isOn: Bool
  private let toggle: () -> Void

  public init(_ words: Forms, isOn: Bool, toggle: @escaping () -> Void) {
    self.words = words
    self.isOn = isOn
    self.toggle = toggle
  }

  public var body: some View {
    ChoiceButton(choice: Choice(0, words), isPicked: isOn, hasEdge: true, pick: toggle)
      .accessibilityAddTraits(.isToggle)
  }
}

/// One of a few answers, as chips that wrap, outside a form.
public struct PickChips<Value: Hashable>: View {
  private let label: String
  private let choices: [Choice<Value>]
  private let picked: Value?
  private let pick: (Value) -> Void

  /// `label` names the group for VoiceOver; what is over it is drawn by its
  /// screen.
  public init(
    _ label: String, _ choices: [Choice<Value>], picked: Value?, pick: @escaping (Value) -> Void
  ) {
    self.label = label
    self.choices = choices
    self.picked = picked
    self.pick = pick
  }

  public var body: some View {
    WrappingRows(gap: Space.step2) {
      ForEach(choices) { choice in
        ChoiceButton(choice: choice, isPicked: picked == choice.id, hasEdge: true) {
          pick(choice.id)
        }
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(label)
  }
}
