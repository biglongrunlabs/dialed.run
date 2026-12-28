import DialedDesignCore
import DialedDomain
import Feed
import Foundation
import Gates

extension CompositionRoot {
  /// `log` opens a run that is ready to log.
  func feedModel(
    root: RootModel, log: @escaping @MainActor (UUID) -> Void = { _ in },
    openTheCall: @escaping @MainActor () -> Void
  ) -> FeedModel {
    FeedModel(
      source: services, waitingRuns: NoRunsWaiting(), photos: photos, clock: clock,
      stale: FeedTiming.staleMinutes * 60,
      exits: .init { await root.askAgain() } log: { log($0) } openTheCall: { openTheCall() }
    )
  }

  /// The run whose kit has this id.
  func entryModel(_ id: String, root: RootModel) -> EntryModel {
    EntryModel(id, source: services, photos: photos) { await root.askAgain() }
  }
}

/// Until the app reads Health's runs, none is ready to log.
private struct NoRunsWaiting: WaitingRunSource {
  func waitingRun() async -> ReadyRun? {
    nil
  }
}
