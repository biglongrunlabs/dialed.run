import DialedDesignCore
import DialedDesignSystem
import DialedDomain
import Log
import SwiftUI

/// Who sees this run, and what is true of the one picked.
struct AudienceChoice<Model: ChoosesAudience>: View {
  let model: Model

  var body: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      Heading(.log(.audience), .kicker)
      PickChips(
        CopyKey.log(.audience).text,
        WritableAudience.allCases.map { Choice($0, Forms(CopyKey.audience($0).text)) },
        picked: model.audience, pick: model.share
      )
      Words(.audienceWhy(model.audience), .small)
      switch model.audience {
      case .private: privateLine
      case .runners: EmptyView()
      case .world: Words(.log(.openPreviews), .small, in: .muted)
      }
    }
  }

  @ViewBuilder private var privateLine: some View {
    if !model.canShare {
      Words(.log(.confirmEmailLine), .small, in: .muted)
      WebLink(.log(.confirmEmail), action: model.confirmEmail)
    } else if model.totals != .unknown {
      Words(.log(model.totals == .counted ? .notShownButCounts : .notShown), .small, in: .muted)
      WebLink(.log(.change), action: model.changeCounting)
        .accessibilityHint(CopyKey.log(.changeCounting).text)
    }
  }
}
