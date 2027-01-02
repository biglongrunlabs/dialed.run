public import DialedDomain
public import DialedRunStore
public import Foundation

/// A run from Apple Health, as the flow logs it: one run of the store.
public actor StoredRun: RunBeingLogged {
  private let workout: UUID
  private let store: any RunStore
  private let zone: TimeZone
  /// The run as it first opened: once open, trying again past the 12 hours
  /// still goes on with it until it leaves the phone.
  private var opened: LoggableRun?

  /// `zone` is the runner's, which the server uses until it knows the run's.
  public init(workout: UUID, store: any RunStore, zone: TimeZone) {
    self.workout = workout
    self.store = store
    self.zone = zone
  }

  public func open() async throws -> RunToLog? {
    try await whileItWaits { try await openRun() }
  }

  public func send(_ distance: Distance) async throws -> String? {
    try await whileItWaits {
      try await store.send(workout, distance: distance)?.serverID?.text
    }
  }

  // The server has both already. A store that cannot be written now learns of
  // them when it next asks the server.

  public func attached(kitID: String) async {
    try? await store.attached(kit: kitID, to: workout)
  }

  public func savedVerdict() async {
    try? await store.savedVerdict(on: workout)
  }

  private func openRun() async throws -> RunToLog? {
    if let run = try await store.open(workout) {
      opened = run
      if run.distance == nil {
        return toLog(run)
      }
      return try await store.send(workout, distance: nil).map(toLog)
    }
    guard let opened else { return nil }
    do {
      return try await store.send(workout, distance: nil).map(toLog)
    } catch NotSendable.noDistance {
      return toLog(opened)
    }
  }

  /// Answers nothing for a run that has left the phone, as one the runner has
  /// open does 24 hours after it ended. The runs are hidden once nobody is signed in: the app's
  /// root is leaving the flow then, so it ends as a flow that was closed.
  private func whileItWaits<Answer: Sendable>(
    _ ask: () async throws -> Answer?
  ) async throws -> Answer? {
    do {
      return try await ask()
    } catch NotSendable.notWaiting {
      return nil
    } catch is RunsHidden {
      throw CancellationError()
    }
  }

  private nonisolated func toLog(_ run: LoggableRun) -> RunToLog {
    RunToLog(
      day: RunDay(
        startedAt: run.interval.start, observedZone: nil, runnerZone: zone.identifier
      ),
      duration: run.interval.duration, id: run.serverID?.text, kitID: run.kitID
    )
  }
}
