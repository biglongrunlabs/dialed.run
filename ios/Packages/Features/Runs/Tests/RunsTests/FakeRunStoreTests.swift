import DialedDomain
import DialedRunStore
import Foundation
import Testing

struct FakeRunStoreTests {
  private static let workout = UUID()

  private let serverID: RunID
  private let store: FakeRunStore

  init() throws {
    let interval = RunInterval(start: .now, duration: RunDuration(seconds: 2700))
    serverID = try #require(RunID("01KD0000000000000000000000"))
    store = FakeRunStore(
      [
        LoggableRun(id: Self.workout, interval: interval, distance: nil),
        LoggableRun(id: UUID(), interval: interval, distance: Distance(metres: 5000))
      ],
      serverID: serverID
    )
  }

  @Test func `a run is logged step by step, and the other is left alone`() async throws {
    let other = try await store.runs()[1]
    await #expect(throws: NotSendable.noDistance) {
      try await store.send(Self.workout, distance: nil)
    }
    let typed = Distance(metres: 8000)
    let sent = try #require(try await store.send(Self.workout, distance: typed))
    #expect(sent.distance == Distance(metres: 8000))
    #expect(sent.serverID == serverID)
    #expect(sent.step == .kit)
    try await store.attached(kit: "kit", to: Self.workout)
    #expect(try await store.open(Self.workout)?.step == .verdict)
    try await store.savedVerdict(on: Self.workout)
    #expect(try await store.runs() == [other])
  }

  @Test func `a run that is not there is not sent`() async {
    await #expect(throws: NotSendable.notWaiting) { try await store.send(UUID(), distance: nil) }
  }

  @Test func `it fails until it is told not to`() async throws {
    await store.fail(with: Failed())
    await #expect(throws: Failed.self) { try await store.refresh() }
    await store.fail(with: nil)
    try await store.refresh()
  }
}
