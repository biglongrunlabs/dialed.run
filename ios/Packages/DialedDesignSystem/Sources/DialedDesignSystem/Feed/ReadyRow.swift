public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// The one line that stands out from its page: a run that is waiting, which
/// opens when it is pressed (iOS-1 item 10g).
public struct ReadyRow: View {
  private let words: Forms
  private let action: () -> Void

  public init(_ words: Forms, action: @escaping () -> Void) {
    self.words = words
    self.action = action
  }

  public var body: some View {
    Button(action: action) {
      HStack(spacing: Space.step3) {
        Text(verbatim: words.shown)
          .lettered(TypeStep.small, .ground, .semibold)
          .multilineTextAlignment(.leading)
          .frame(maxWidth: .infinity, alignment: .leading)
        Icon(.forward, size: 18, beside: TypeStep.small)
          .foregroundStyle(.role(.ground))
      }
      .padding(.horizontal, Space.step4)
      .padding(.vertical, Space.step3)
      .frame(minHeight: Height.control)
      .background(.role(.ink), in: shape)
      .contentShape(shape)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(words.said)
  }

  private var shape: RoundedRectangle {
    RoundedRectangle(cornerRadius: Radius.card)
  }
}
