public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// The five verdicts in one row, coldest first. At an accessibility text size
/// they are five full-width rows (round 72, item 7).
public struct VerdictScale: View {
  @Environment(\.dynamicTypeSize) private var size
  private let picked: Verdict?
  private let choose: (Verdict) -> Void

  public init(picked: Verdict?, choose: @escaping (Verdict) -> Void) {
    self.picked = picked
    self.choose = choose
  }

  public var body: some View {
    layout {
      ForEach(Verdict.allCases, id: \.self) { verdict in
        VerdictCell(verdict: verdict, isPicked: picked == verdict) { choose(verdict) }
      }
    }
    .fixedSize(horizontal: false, vertical: true)
    .haptic(.verdictChoice, with: picked)
  }

  private var layout: AnyLayout {
    size.isAccessibilitySize
      ? AnyLayout(VStackLayout(spacing: Space.step2))
      : AnyLayout(HStackLayout(spacing: Space.step1))
  }
}

private struct VerdictCell: View {
  let verdict: Verdict
  let isPicked: Bool
  let choose: () -> Void

  var body: some View {
    Button(action: choose) {
      HStack(spacing: Space.step1 / 2) {
        bracket("[")
        Text(verbatim: verdict.label.uppercased())
          .accessibilityLabel(verdict.label)
          .frame(maxWidth: .infinity)
        bracket("]")
      }
      .lettered(TypeStep.micro, isPicked ? role(verdict.hue.onFill) : .ink, .semibold)
      .multilineTextAlignment(.center)
      .padding(.vertical, Space.step3)
      .padding(.horizontal, Space.step1)
      .frame(maxWidth: .infinity, minHeight: Height.control, maxHeight: .infinity)
      .background { shape.fill(.role(role(verdict.hue.fill))).opacity(isPicked ? 1 : 0) }
      .overlay {
        if !isPicked {
          ControlEdge(shape: shape)
        }
      }
      .contentShape(shape)
    }
    .buttonStyle(.plain)
    .flips(with: isPicked)
    .accessibilityLabel(verdict.label)
    .accessibilityAddTraits(isPicked ? .isSelected : [])
  }

  private var shape: RoundedRectangle {
    RoundedRectangle(cornerRadius: Radius.card)
  }

  /// It keeps its place while it is hidden, so the word doesn't move.
  @ViewBuilder
  private func bracket(_ side: String) -> some View {
    if isPicked {
      Text(verbatim: side)
    } else {
      Text(verbatim: side).hidden()
    }
  }

  /// A test holds every verdict's hue to a role, so ink is never drawn.
  private func role(_ name: String) -> Role {
    Role.named(name) ?? .ink
  }
}
