public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// The hour on show, which opens the sheet that changes it.
public struct HourButton: View {
  /// The mark that says it opens something.
  private static let opens = "\u{25BE}"

  private let hour: Forms
  private let action: () -> Void

  public init(_ hour: Forms, action: @escaping () -> Void) {
    self.hour = hour
    self.action = action
  }

  public var body: some View {
    Button(action: action) {
      HStack(spacing: Space.step2) {
        MonoText(hour, .small)
        Text(verbatim: Self.opens)
          .lettered(TypeStep.monoSm, .ink)
          .accessibilityHidden(true)
      }
      .padding(.horizontal, Space.step4)
      .padding(.vertical, Space.step2)
      .frame(minHeight: Height.target)
      .overlay { shape.strokeBorder(.role(.ink)).allowsHitTesting(false) }
      .contentShape(shape)
    }
    .buttonStyle(.plain)
  }

  /// A pill on one line. On two, a capsule's ends would cut into the words.
  private var shape: RoundedRectangle {
    RoundedRectangle(cornerRadius: Height.target / 2)
  }
}

/// The hour and the effort a Call is for, over its verb. While another Call is
/// on its way this is the part that is out of date, so it is what breathes.
public struct HourLine: View {
  private let hour: Forms
  private let isLoading: Bool

  public init(_ hour: Forms, isLoading: Bool) {
    self.hour = hour
    self.isLoading = isLoading
  }

  public var body: some View {
    SlowLabel(hour, isLoading: isLoading, hangs: true, in: .monoXs)
      .lettered(TypeStep.monoXs, .label)
      .multilineTextAlignment(.leading)
  }
}
