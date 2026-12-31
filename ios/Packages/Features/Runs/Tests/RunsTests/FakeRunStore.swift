import DialedDomain
import DialedRunStore
import Foundation

/// A `RunStore` in memory. A run is sent under the id it is given here.
actor FakeRunStore: RunStore {
  private let serverID: RunID
  private var list: [LoggableRun]
  private var failure: (any Error)?

  init(_ runs: [LoggableRun], serverID: RunID) {
    list = runs
    self.serverID = serverID
  }

  /// Every call throws this from now on; nothing ends that.
  func fail(with error: (any Error)?) {
    failure = error
  }

  func runs() async throws -> [LoggableRun] {
    try answer()
    return list
  }

  func refresh() async throws {
    try answer()
  }

  func open(_ workout: UUID) async throws -> LoggableRun? {
    try answer()
    return list.first { $0.id == workout }
  }

  func send(_ workout: UUID, distance: Distance?) async throws -> LoggableRun? {
    guard let run = try await open(workout) else { throw NotSendable.notWaiting }
    guard let distance = distance ?? run.distance else { throw NotSendable.noDistance }
    try change(workout) { run in
      run.serverID = serverID
      run.distance = distance
    }
    return try await open(workout)
  }

  func attached(kit: String, to workout: UUID) async throws {
    try change(workout) { $0.kitID = kit }
  }

  func savedVerdict(on workout: UUID) async throws {
    try answer()
    list.removeAll { $0.id == workout }
  }

  private func change(_ workout: UUID, _ change: (inout LoggableRun) -> Void) throws {
    try answer()
    for index in list.indices where list[index].id == workout {
      change(&list[index])
    }
  }

  private func answer() throws {
    if let failure {
      throw failure
    }
  }
}
