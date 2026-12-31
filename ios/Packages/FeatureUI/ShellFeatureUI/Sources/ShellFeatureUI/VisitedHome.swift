public import Shell
public import SwiftUI
import DialedDesignSystem

/// The signed-in app, which starts again where a tapped notification points.
/// It is a cut, as `NAVIGATION` has it.
///
/// The visits go with it: a runner who signs in again starts on the feed, and
/// not at the run an earlier notification named.
public struct VisitedHome<Home: View>: View {
  @State private var visits: HomeVisits
  private let home: (HomeVisit) -> Home

  public init(_ visits: HomeVisits, @ViewBuilder home: @escaping (HomeVisit) -> Home) {
    _visits = State(initialValue: visits)
    self.home = home
  }

  public var body: some View {
    home(visits.visit)
      .id(visits.visit.id)
      .transaction(value: visits.visit) { $0.disablesAnimations = true }
      .onChange(of: visits.isDue, initial: true) { visits.follow() }
      .task(id: visits.next) {
        // Another place cancels this one, and has its own turn.
        if visits.next != nil, await (try? Covers.putAway()) != nil {
          visits.arrive()
        }
      }
  }
}
