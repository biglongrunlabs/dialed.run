public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// A run's verdict on a card or a row: its word in its colour. Beside a
/// temperature the word could be the weather's, so it is said as a verdict.
public struct VerdictChip: View {
  private let verdict: Verdict

  public init(_ verdict: Verdict) {
    self.verdict = verdict
  }

  public var body: some View {
    MonoText(
      Forms(shown: verdict.label, said: CopyKey.said(verdict)), .extraSmall,
      in: role(verdict.hue.onFill)
    )
    .padding(.horizontal, Space.step2)
    .padding(.vertical, Space.step1)
    .background(.role(role(verdict.hue.fill)), in: .capsule)
  }

  /// A test holds every verdict's hue to a role, so ink is never drawn.
  private func role(_ name: String) -> Role {
    Role.named(name) ?? .ink
  }
}
