public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// A small control in a pill: ink while what it opens is doing something.
public struct PillButton: View {
  private let words: Forms
  private let isOn: Bool
  private let action: () -> Void

  public init(_ words: Forms, isOn: Bool, action: @escaping () -> Void) {
    self.words = words
    self.isOn = isOn
    self.action = action
  }

  public var body: some View {
    Button(action: action) {
      MonoText(words, .small, in: isOn ? .ground : .ink)
        .padding(.horizontal, Space.step4)
        .frame(minHeight: Height.target)
        .background { Capsule().fill(.role(.ink)).opacity(isOn ? 1 : 0) }
        .overlay {
          if !isOn {
            ControlEdge(shape: Capsule())
          }
        }
        .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(words.said)
  }
}
