public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// A band of temperature, and what there is for it.
public struct Rung: Identifiable, Sendable {
  public let id: Double
  let band: Forms
  let count: String?

  public init(id: Double, _ band: Forms, count: String?) {
    self.id = id
    self.band = band
    self.count = count
  }
}

/// Bands from the coldest to the warmest, each with its count, over the
/// weather's credit. With no band there is nothing.
public struct Rungs: View {
  private let title: CopyKey
  private let rungs: [Rung]
  private let none: CopyKey

  /// `none` is what a band with no count says.
  public init(_ title: CopyKey, _ rungs: [Rung], none: CopyKey) {
    self.title = title
    self.rungs = rungs
    self.none = none
  }

  public var body: some View {
    if !rungs.isEmpty {
      VStack(alignment: .leading, spacing: Space.step2) {
        ListSection(Forms(title.text), rungs, style: .ruled) { rung in
          SideBySide {
            Text(verbatim: rung.band.shown)
              .lettered(TypeStep.body, .ink, .semibold)
              .accessibilityLabel(rung.band.said)
          } trailing: {
            if let count = rung.count {
              Bracketed(Forms(count), .extraSmall)
            } else {
              MonoText(Forms(none.text), .extraSmall, in: .muted)
            }
          }
          .padding(.vertical, Space.step2)
          .accessibilityElement(children: .combine)
        }
        WeatherCredit(.small)
      }
    }
  }
}

/// Two things at the ends of a line, or one over the other where they don't fit.
struct SideBySide<Leading: View, Trailing: View>: View {
  /// A control of the system's has no baseline of its words to line up by.
  var alignment = VerticalAlignment.firstTextBaseline
  @ViewBuilder let leading: Leading
  @ViewBuilder let trailing: Trailing

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(alignment: alignment, spacing: Space.step3) {
        leading
        Spacer(minLength: 0)
        trailing
      }
      VStack(alignment: .leading, spacing: Space.step1) {
        leading
        trailing
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

struct Rule: View {
  var body: some View {
    Rectangle()
      .fill(.role(.hairline))
      .frame(height: 1)
      .accessibilityHidden(true)
  }
}
