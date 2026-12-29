public import SwiftUI
import DialedDesignCore

/// The black band at the top of the flow of logging a run. It is part of the
/// page and scrolls with it, and the bar's buttons float on it (iOS-2 item 5).
public struct InkBand<Content: View>: View {
  /// Taller than any bar and any pull past the top.
  private static var reach: Double {
    1000
  }

  private let content: Content

  public init(@ViewBuilder content: () -> Content) {
    self.content = content()
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step1) { content }
      .padding(Space.step5)
      .frame(maxWidth: .infinity, alignment: .leading)
      // The band goes on up behind the clock and the bar's buttons, as one
      // shape: on a dark page a ground has an edge.
      .padding(.top, Self.reach)
      .ground(.ink)
      .padding(.top, -Self.reach)
  }
}

/// The page under a band, with the gutters the band does without.
public struct UnderBand<Content: View>: View {
  private let content: Content

  public init(@ViewBuilder content: () -> Content) {
    self.content = content()
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step6) { content }
      .padding(.horizontal, Space.step5)
      .padding(.bottom, Space.step8)
  }
}
