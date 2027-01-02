import DialedAPI
import DialedDesignCore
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
  private var sendFailure: (any Error)?
  private var isReady = true
  private var isDone = false

  init(_ run: LoggableRun?) {
    self.run = run
  }

  func fail(with error: (any Error)?) {
    failure = error
  }

  func failSend(with error: (any Error)?) {
    sendFailure = error
  }

  /// Past the 12 hours: no longer offered to open, while still held to send.
  func leaveList() {
    isReady = false
  }

  /// No longer held on the phone either.
  func drop() {
    run = nil
  }

  /// Its verdict was given on the web.
  func finish() {
    isDone = true
  }

  func open(_: UUID) async throws -> LoggableRun? {
    try answer("open")
    return isReady ? run : nil
  }

  func send(_: UUID, distance: Distance?) async throws -> LoggableRun? {
    try answer(["send", distance.map { "\($0.metres)" }].compactMap(\.self).joined(separator: " "))
    if let sendFailure {
      throw sendFailure
    }
    guard run != nil else { throw NotSendable.notWaiting }
    if run?.serverID == nil {
      guard let distance = distance ?? run?.distance else { throw NotSendable.noDistance }
      run?.distance = distance
      run?.serverID = RunID("01KD0000000000000000000000")
    }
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

@MainActor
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

  @Test func `a run opened before the 12 hours still reopens after them`() async throws {
    let store = OneRun(Self.waiting(metres: nil))
    let run = try stored(store)
    let first = try #require(try await run.open())
    #expect(first.id == nil)
    await store.leaveList()
    // Retrying before a distance was sent keeps the run open.
    #expect(try await run.open() == first)
    // A flow that did not open it before the 12 hours still gets nothing.
    #expect(try await stored(store).open() == nil)
    #expect(await store.calls.last == "open")
    // Retrying after the distance was sent finds the run on the server.
    #expect(try await run.send(Distance(metres: 5000)) == "01KD0000000000000000000000")
    #expect(try await run.open()?.id == "01KD0000000000000000000000")
    // Once it is no longer held on the phone either, there is nothing left to log.
    await store.drop()
    #expect(try await run.open() == nil)
  }

  @Test func `a run with a distance that failed to send retries after the 12 hours`() async throws {
    let store = OneRun(Self.waiting(metres: 10000))
    await store.failSend(with: APIFailure.unreachable)
    let run = try stored(store)
    await #expect(throws: APIFailure.unreachable) { try await run.open() }
    await store.leaveList()
    await store.failSend(with: nil)
    #expect(try await run.open()?.id == "01KD0000000000000000000000")
  }

  @Test func `trying again after a failed kit load past the 12 hours opens the kit`() async throws {
    let store = OneRun(Self.waiting(metres: nil))
    let service = ToldService()
    let flow = try LogFlowModel(
      source: stored(store),
      context: LogContext(
        service: service, drafts: Drafts { true }, owed: .test(service), askGate: {},
        pause: { _ in try Task.checkCancellation() }
      ),
      makeKey: { "one-key" }, photos: ToldPhotos().asked
    )
    await flow.open()
    guard case let .distance(step) = flow.step else { Issue.record("not distance"); return }
    await store.leaveList()
    step.typed = "5"
    await step.submit()
    guard case let .stopped(failure) = flow.step else { Issue.record("not stopped"); return }
    #expect(failure.canRetry)
    service.tell { $0.options = [.success(.test())] }
    await flow.open()
    guard case let .kit(kit) = flow.step else { Issue.record("not kit"); return }
    #expect(kit.options == .test())
  }
}
