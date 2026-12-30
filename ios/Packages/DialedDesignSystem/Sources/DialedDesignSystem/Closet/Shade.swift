public import SwiftUI
import DialedDesignCore

/// The exact shade a runner chose for a piece, as a small square. It is data
/// and not a control, and the colour's words beside it say what it is.
public struct Shade: View {
  @ScaledMetric(relativeTo: .caption) private var side = 12.0
  private let color: HexColor

  /// Nothing for what is not a shade.
  public init?(_ hex: String?) {
    guard let color = hex.flatMap(HexColor.init(hex:)) else { return nil }
    self.color = color
  }

  public var body: some View {
    Rectangle()
      .fill(Color(color.resolved))
      .overlay { Rectangle().strokeBorder(.role(.hairline2)) }
      .frame(width: side, height: side)
      .accessibilityHidden(true)
  }
}
