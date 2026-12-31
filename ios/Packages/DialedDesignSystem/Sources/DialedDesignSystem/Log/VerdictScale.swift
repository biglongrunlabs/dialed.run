public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// The five verdicts in one row, coldest first. At an accessibility text size
/// (round 72, item 3), and where a word would not fit its box, they are five
/// full-width rows.
public struct VerdictScale: View {
  @Environment(\.dynamicTypeSize) private var size
  private let picked: Verdict?
  private let choose: (Verdict) -> Void

  public init(picked: Verdict?, choose: @escaping (Verdict) -> Void) {
    self.picked = picked
    self.choose = choose
  }

  public var body: some View {
    VerdictBoxes(areRows: size.isAccessibilitySize) {
      ForEach(Verdict.allCases, id: \.self) { verdict in
        VerdictCell(verdict: verdict, isPicked: picked == verdict) { choose(verdict) }
      }
      ForEach(Verdict.allCases, id: \.self) { verdict in
        VerdictFace(words: verdict.inTwoLines, said: verdict.label, isPicked: true)
          .lettered(TypeStep.micro, .ink, .semibold)
          .hidden()
          .accessibilityHidden(true)
          .layoutValue(key: IsRuler.self, value: true)
      }
    }
    .haptic(.verdictChoice, with: picked)
  }
}

/// Marks what is there to be measured, and is never seen.
private nonisolated struct IsRuler: LayoutValueKey {
  static let defaultValue = false
}

/// Boxes of one width side by side, or full-width rows where a box would have
/// to break a word. One layout does both, so a box is the same box in either.
private struct VerdictBoxes: Layout {
  let areRows: Bool

  func sizeThatFits(
    proposal: ProposedViewSize, subviews: Subviews, cache _: inout Void
  ) -> CGSize {
    let frames = frames(of: subviews, in: proposal.width ?? 0)
    return CGSize(width: frames.last?.maxX ?? 0, height: frames.last?.maxY ?? 0)
  }

  func placeSubviews(
    in bounds: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout Void
  ) {
    for (view, frame) in zip(boxes(in: subviews), frames(of: subviews, in: bounds.width)) {
      view.place(
        at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY),
        proposal: ProposedViewSize(frame.size)
      )
    }
  }

  private func boxes(in subviews: Subviews) -> [LayoutSubview] {
    subviews.filter { !$0[IsRuler.self] }
  }

  private func frames(of subviews: Subviews, in width: CGFloat) -> [CGRect] {
    let boxes = boxes(in: subviews)
    let count = Double(boxes.count)
    let column = (width - Space.step1 * (count - 1)) / count
    let widest = subviews.filter { $0[IsRuler.self] }.map { $0.sizeThatFits(.unspecified).width }.max() ?? 0
    guard areRows || widest > column else {
      let heights = boxes.map { $0.sizeThatFits(ProposedViewSize(width: column, height: nil)).height }
      return boxes.indices.map { index in
        CGRect(x: Double(index) * (column + Space.step1), y: 0, width: column, height: heights.max() ?? 0)
      }
    }
    var top = 0.0
    return boxes.map { box in
      let height = box.sizeThatFits(ProposedViewSize(width: width, height: nil)).height
      defer { top += height + Space.step2 }
      return CGRect(x: 0, y: top, width: width, height: height)
    }
  }
}

private struct VerdictCell: View {
  let verdict: Verdict
  let isPicked: Bool
  let choose: () -> Void

  var body: some View {
    Button(action: choose) {
      VerdictFace(words: verdict.label.uppercased(), said: verdict.label, isPicked: isPicked)
        .lettered(TypeStep.micro, isPicked ? role(verdict.hue.onFill) : .ink, .semibold)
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

  /// A test holds every verdict's hue to a role, so ink is never drawn.
  private func role(_ name: String) -> Role {
    Role.named(name) ?? .ink
  }
}

/// A verdict's words, and its brackets once it is picked. They lie over the
/// room beside the words, which is there either way, so the words don't move.
/// Keep them there: beside the words in a stack, they look the same, but
/// Apple's audit reports words that are whole as clipped (iOS 26.5).
private struct VerdictFace: View {
  let words: String
  let said: String
  let isPicked: Bool

  var body: some View {
    Text(verbatim: words)
      .accessibilityLabel(said)
      .multilineTextAlignment(.center)
      .frame(maxWidth: .infinity)
      .padding(.horizontal, Space.step1 + Space.step1 / 2)
      .overlay(alignment: .leading) { bracket("[") }
      .overlay(alignment: .trailing) { bracket("]") }
      .padding(.vertical, Space.step3)
      .padding(.horizontal, Space.step1)
  }

  @ViewBuilder
  private func bracket(_ side: String) -> some View {
    if isPicked {
      Text(verbatim: side)
    }
  }
}

extension Verdict {
  /// Broken before the last word, so its width is what its longest line needs.
  var inTwoLines: String {
    let words = label.uppercased()
    guard let space = words.lastIndex(of: " ") else { return words }
    return words[..<space] + "\n" + words[words.index(after: space)...]
  }
}
