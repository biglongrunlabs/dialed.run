public import DialedDesignCore
public import DialedDomain
public import SwiftUI

/// A block the size of the content it stands for. It breathes, as every wait
/// does, and VoiceOver skips it.
public struct Skeleton: View {
  @ScaledMetric private var height: Double
  private let width: CGFloat?

  /// One line of text in a step, as wide as `width` or as the space it has.
  public init(_ step: TypeStep, width: Double? = nil) {
    self.width = width.map { CGFloat($0) }
    _height = ScaledMetric(
      wrappedValue: step.size * step.lineHeight, relativeTo: Font.TextStyle(step.relativeTo)
    )
  }

  public var body: some View {
    RoundedRectangle(cornerRadius: Radius.tight)
      .fill(.role(.hairline))
      .frame(width: width, height: height)
      .breathes()
      .accessibilityHidden(true)
  }
}

/// The label of what was pressed. Once its screen has been loading for a
/// while, brackets breathe round it (X3). It keeps its width, so nothing beside
/// it moves, and is said the same way throughout.
///
/// One that `hangs` has its brackets in the margins, so that it still starts
/// where the lines over and under it do.
public struct SlowLabel: View {
  @State private var isSlow = false
  private let label: Forms
  private let isLoading: Bool
  private let hangs: Bool

  public init(_ label: Forms, isLoading: Bool, hangs: Bool = false) {
    self.label = label
    self.isLoading = isLoading
    self.hangs = hangs
  }

  public var body: some View {
    bracketed
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(label.said)
      .task(id: isLoading) {
        isSlow = false
        guard isLoading, await SlowWait.passed() else { return }
        isSlow = true
      }
  }

  @ViewBuilder private var bracketed: some View {
    if hangs {
      Text(verbatim: label.shown)
        .overlay(alignment: .topLeading) {
          bracket("[").fixedSize().alignmentGuide(.leading) { $0[.trailing] }
        }
        .overlay(alignment: .bottomTrailing) {
          bracket("]").fixedSize().alignmentGuide(.trailing) { $0[.leading] }
        }
    } else {
      HStack(alignment: .firstTextBaseline, spacing: 0) {
        bracket("[")
        Text(verbatim: label.shown)
        bracket("]")
      }
    }
  }

  private func bracket(_ side: String) -> some View {
    Text(verbatim: side)
      .breathes(isSlow)
      .opacity(isSlow ? 1 : 0)
  }
}
