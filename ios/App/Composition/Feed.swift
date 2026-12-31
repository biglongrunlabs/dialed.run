import DialedDebugHooks
import DialedDesignCore
import DialedDomain
import DialedRunStore
import Feed
import Foundation
import Gates

extension CompositionRoot {
  /// `log` opens a run that is ready to log.
  func feedModel(
    root: RootModel, log: @escaping @MainActor (UUID) -> Void,
    openTheCall: @escaping @MainActor () -> Void
  ) -> FeedModel {
    FeedModel(
      source: services, waitingRuns: RunsWaiting(store: runEdges?.store), photos: photos, clock: clock,
      stale: FeedTiming.staleMinutes * 60,
      exits: .init { await root.askAgain() } log: { log($0) } openTheCall: { openTheCall() }
    )
  }

  /// The run whose kit has this id.
  func entryModel(_ id: String, root: RootModel) -> EntryModel {
    EntryModel(id, source: services, photos: photos) { await root.askAgain() }
  }
}

/// The run the feed's line names: the latest the store still calls recent. A
/// store that cannot be read, as on a locked phone, names none.
struct RunsWaiting: WaitingRunSource {
  /// None in a build that does not read Health's runs yet.
  let store: (any RunStore)?

  func waitingRun() async -> ReadyRun? {
    let runs = await (try? store?.runs()) ?? []
    return runs.first(where: \.isRecent).map { run in
      ReadyRun(id: run.id, distance: run.distance, duration: run.interval.duration)
    }
  }
}
