import DialedAPI
import DialedDomain
import DialedPlatform
import DialedRunStore
import Foundation
import Log
import Testing

/// One run of the store, on the phone and on the server. Opening and sending
/// answer as told.
private actor OneRun: RunStore {
  private(set) var calls: [String] = []
  private var run: LoggableRun?
  private var failure: (any Error)?
  private var isDone = false

  init(_ run: LoggableRun?) {
    self.run = run
  }

  func fail(with error: any Error) {
    failure = error
  }

  /// Its verdict was given on the web.
  func finish() {
    isDone = true
  }

  func open(_: UUID) async throws -> LoggableRun? {
    try answer("open")
    return run
  }

  func send(_: UUID, distance: Distance?) async throws -> LoggableRun? {
    try answer(["send", distance.map { "\($0.metres)" }].compactMap(\.self).joined(separator: " "))
    if let distance {
      run?.distance = distance
    }
    run?.serverID = RunID("01KD0000000000000000000000")
    return isDone ? nil : run
  }

  func attached(kit: String, to _: UUID) async throws {
    try answer("attached \(kit)")
  }

  func savedVerdict(on _: UUID) async throws {
    try answer("saved")
  }

  func runs() async throws -> [LoggableRun] {
    []
  }

  func refresh() async throws {}

  private func answer(_ call: String) throws {
    calls.append(call)
    if let failure {
      throw failure
    }
  }
}

struct StoredRunTests {
  /// Tuesday 2026-12-22, 6:04 AM in Chicago, for 48:12.
  private static func waiting(metres: Double?, kitID: String? = nil) -> LoggableRun {
    LoggableRun(
      id: UUID(),
      interval: RunInterval(
        start: Date(timeIntervalSince1970: 1_797_941_040), duration: RunDuration(seconds: 2892)
      ),
      distance: metres.map(Distance.init), kitID: kitID
    )
  }

  private func stored(_ store: OneRun) throws -> StoredRun {
    try StoredRun(
      workout: UUID(), store: store, zone: #require(TimeZone(identifier: "America/Chicago"))
    )
  }

  @Test func `a run with a distance is sent as it opens`() async throws {
    let store = OneRun(Self.waiting(metres: 10000, kitID: "K1"))
    let run = try #require(try await stored(store).open())
    #expect(run.day.label == "Tue Dec 22")
    #expect(run.day.clock == "6:04 AM")
    #expect(run.duration == RunDuration(seconds: 2892))
    #expect(run.id == "01KD0000000000000000000000")
    #expect(run.kitID == "K1")
    #expect(await store.calls == ["open", "send"])
  }

  @Test func `a run with none is not sent until it has one`() async throws {
    let store = OneRun(Self.waiting(metres: nil))
    let stored = try stored(store)
    #expect(try await stored.open()?.id == nil)
    #expect(await store.calls == ["open"])
    #expect(try await stored.send(Distance(metres: 5000)) == "01KD0000000000000000000000")
    #expect(await store.calls == ["open", "send 5000.0"])
  }

  @Test func `a run that is gone, or has its verdict, has nothing to log`() async throws {
    #expect(try await stored(OneRun(nil)).open() == nil)
    let done = OneRun(Self.waiting(metres: 5000))
    await done.finish()
    #expect(try await stored(done).open() == nil)
    #expect(try await stored(done).send(Distance(metres: 5000)) == nil)
  }

  @Test func `a run that left the list while its distance was typed has nothing to log`() async throws {
    let store = OneRun(Self.waiting(metres: nil))
    await store.fail(with: NotSendable.notWaiting)
    #expect(try await stored(store).send(Distance(metres: 5000)) == nil)
  }

  @Test func `the store is told of the kit and the verdict`() async throws {
    let store = OneRun(Self.waiting(metres: 5000))
    let stored = try stored(store)
    await stored.attached(kitID: "K1")
    await stored.savedVerdict()
    #expect(await store.calls == ["attached K1", "saved"])
  }

  @Test func `signing out ends it as closing does`() async throws {
    let store = OneRun(Self.waiting(metres: 5000))
    await store.fail(with: RunsHidden())
    let stored = try stored(store)
    await #expect(throws: CancellationError.self) { try await stored.open() }
    await #expect(throws: CancellationError.self) { try await stored.send(Distance(metres: 5)) }
  }

  @Test func `any other failure is the flow's to say`() async throws {
    let store = OneRun(Self.waiting(metres: 5000))
    await store.fail(with: RunRefusal.conflict)
    let stored = try stored(store)
    await #expect(throws: RunRefusal.conflict) { try await stored.open() }
  }
}
