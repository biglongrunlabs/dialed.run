import DialedDesignSystem
import DialedDomain
import SwiftUI

/// Before there is a Call: the verdicts still to give, and the bands the runner
/// has run in. Log a run is the button over the tab bar, as on every tab.
struct CountView: View {
  let count: CallCount

  var body: some View {
    CountCard(
      count.title, count: count.remaining, noun: count.noun, progress: count.counted,
      note: count.isNoneCounted ? .call(.noneCounted) : nil
    )
    CoverageView(coverage: count.coverage)
  }
}

struct CoverageView: View {
  let coverage: [CoverageRung]

  var body: some View {
    Rungs(
      .call(.coverage), coverage.map { Rung(id: $0.id, $0.band, count: $0.count) },
      none: .call(.noneYet)
    )
  }
}
