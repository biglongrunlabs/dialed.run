import DialedDomain
import DialedPlatform
import DialedRunStore
import Foundation
import Testing

/// A run the runner has open while something else happens to it (#2266).
final class OpenRunTests {
  private let phone = Phone()
  private let server = Server()
  private let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  /// Both sides of the 12 hours after `noonish`.
  private let justBefore = noonish + 12 * 3600 - 300
  private let justAfter = noonish + 12 * 3600 + 300

  init() async throws {
    try await signIn(folder)
  }

  deinit {
    try? FileManager.default.removeItem(at: folder)
  }

  private func launch(at now: Date = noonish) -> Launch {
    Launch(folder, phone, server, at: now)
  }

  private func notice(_ run: WorkoutRecord) async throws -> RunID {
    let app = launch()
    _ = await app.intake.check()
    await phone.finish(run)
    _ = await app.intake.check()
    return try #require(try await app.intake.ready().first).runID
  }

  /// What the app does each time it comes to the front.
  private func comeToTheFront(at now: Date) async throws {
    let app = launch(at: now)
    _ = await app.intake.check()
    try await app.store.refresh()
  }

  @Test func `a kit attached just after the 12 hours keeps its run, and what the server calls it`() async throws {
    let late = run()
    let id = try await notice(late)
    await server.has(ServerRun(distance: Distance(metres: 10000), kitID: nil, hasVerdict: false), as: id)
    _ = try await launch(at: justBefore).store.send(late.id, distance: nil)
    try await comeToTheFront(at: justAfter)

    let store = launch(at: justAfter).store
    #expect(try await store.runs().isEmpty)
    try await store.attached(kit: "kit", to: late.id)
    let waiting = try await store.runs()
    #expect(waiting.map(\.id) == [late.id])
    #expect(waiting.map(\.step) == [.verdict])
    #expect(waiting.map(\.serverID) == [id])

    // So a verdict given on the website still ends the wait.
    await server.has(ServerRun(distance: Distance(metres: 10000), kitID: "kit", hasVerdict: true), as: id)
    try await store.refresh()
    #expect(try await store.runs().isEmpty)
  }

  @Test func `a distance typed just after the 12 hours is sent`() async throws {
    let treadmill = run(metres: nil)
    let id = try await notice(treadmill)
    #expect(try await launch(at: justBefore).store.open(treadmill.id)?.distance == nil)
    try await comeToTheFront(at: justAfter)
    await server.goDown()

    let store = launch(at: justAfter).store
    let sent = try await store.send(treadmill.id, distance: Distance(metres: 5000))
    #expect(sent?.serverID == id)
    #expect(sent?.distance == Distance(metres: 5000))
    #expect(await server.sent.map(\.id) == [id])
    // Trying again on the open flow finds it again without sending it twice.
    #expect(try await store.send(treadmill.id, distance: nil) == sent)
    #expect(await server.sent.map(\.id) == [id])
    // It is still not offered to a runner who does not have it open.
    #expect(try await store.open(treadmill.id) == nil)
    #expect(try await store.runs().isEmpty)
  }

  @Test func `a run nobody came back to is not sent a day later`() async throws {
    let old = run()
    _ = try await notice(old)
    let store = launch(at: noonish + 24 * 3600 + 1).store
    await #expect(throws: NotSendable.notWaiting) { try await store.send(old.id, distance: nil) }
    #expect(await server.sent.isEmpty)
  }

  @Test func `an answer asked for before a kit was attached does not take it off`() async throws {
    let new = run()
    let id = try await notice(new)
    let store = launch().store
    await server.has(ServerRun(distance: Distance(metres: 10000), kitID: nil, hasVerdict: false), as: id)
    _ = try await store.send(new.id, distance: nil)
    await server.during { try? await store.attached(kit: "kit", to: new.id) }
    try await store.refresh()
    #expect(try await store.runs().map(\.kitID) == ["kit"])
    // One asked for since then is the server's word again.
    await server.during {}
    try await store.refresh()
    #expect(try await store.runs().map(\.kitID) == [nil])
  }

  @Test func `an answer asked for before a verdict was saved leaves nothing behind`() async throws {
    let new = run()
    let id = try await notice(new)
    let store = launch().store
    await server.has(ServerRun(distance: Distance(metres: 10000), kitID: "kit", hasVerdict: false), as: id)
    _ = try await store.send(new.id, distance: nil)
    await server.during { try? await store.savedVerdict(on: new.id) }
    try await store.refresh()
    #expect(try await store.runs().isEmpty)
    let file = try String(contentsOf: folder.appending(path: "runs"), encoding: .utf8)
    #expect(!file.contains(new.id.uuidString))
  }
}
