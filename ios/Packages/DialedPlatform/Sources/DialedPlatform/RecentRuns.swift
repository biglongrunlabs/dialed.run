public import DialedDomain

/// The runner's recent runs, asked of the server at each look. No answer, or
/// none in time, counts as none: the runner is then asked about a run they may
/// have logged already, and the server still finds it when it is sent.
public struct RecentRuns: KnownRuns {
  /// A look can come while the app is closed, where iOS gives it seconds to
  /// finish in. The new runs are kept only after this answer.
  static let patience = Duration.seconds(5)

  private let ask: @Sendable () async throws -> [RunInterval]
  private let sleep: @Sendable (Duration) async throws -> Void

  public init(
    ask: @escaping @Sendable () async throws -> [RunInterval],
    sleep: @escaping @Sendable (Duration) async throws -> Void
  ) {
    self.ask = ask
    self.sleep = sleep
  }

  public func recent() async -> [RunInterval] {
    await withTaskGroup(of: [RunInterval].self) { [ask, sleep] group in
      group.addTask { await (try? ask()) ?? [] }
      group.addTask {
        try? await sleep(Self.patience)
        return []
      }
      var known: [RunInterval] = []
      if let first = await group.next() {
        known = first
      }
      group.cancelAll()
      return known
    }
  }
}
