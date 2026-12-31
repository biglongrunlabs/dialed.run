import DialedDomain
import DialedPlatform
import DialedRunStore
import Foundation
import Testing

/// Two runners on one phone, whose iOS has allowed the app to read Health.
final class RunnerHealthTests {
  private let phone = Phone()
  private let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)

  deinit {
    try? FileManager.default.removeItem(at: folder)
  }

  private func launch() -> Launch {
    Launch(folder, phone, Server())
  }

  /// The app with this runner in it, who has said yes and has a run waiting.
  private func launch(_ runner: String, noticing run: WorkoutRecord) async throws -> Launch {
    let app = launch()
    try await app.store.signedIn(as: runner)
    try await app.health.ask()
    _ = await app.intake.check()
    await phone.finish(run)
    #expect(await app.intake.check() == .done)
    #expect(try await app.store.runs().map(\.id) == [run.id])
    #expect(await phone.shown == [.finishedRun(run.id)])
    return app
  }

  @Test(arguments: [("dana", "sam"), ("sam", "dana")])
  func `a second runner is offered nothing until they say yes themselves`(
    first: String, second: String
  ) async throws {
    let firsts = run(endedAgo: 7200)
    let app = try await launch(first, noticing: firsts)
    try await app.store.forgetAll()
    try await app.store.signedIn(as: second)
    #expect(try await app.health.setup() == .notAsked)

    let reads = await phone.timesRead
    let between = run(endedAgo: 3600)
    await phone.finish(between)
    #expect(await app.intake.check() == .notSetUp)
    for run in [firsts, between] {
      #expect(try await app.store.open(run.id) == nil)
    }
    #expect(try await app.store.runs().isEmpty)
    #expect(await phone.shown.isEmpty)
    #expect(await phone.timesRead == reads)

    try await app.health.ask()
    #expect(try await app.health.setup() == .asked)
    #expect(await app.intake.check() == .done)
    #expect(try await app.store.runs().isEmpty)
    let after = run()
    await phone.finish(after)
    _ = await app.intake.check()
    #expect(try await app.store.runs().map(\.id) == [after.id])
    #expect(await phone.shown == [.finishedRun(after.id)])
  }

  @Test func `each yes is kept through a sign-out, a restart and the other's turn`() async throws {
    let app = try await launch("dana", noticing: run())
    try await app.store.forgetAll()
    try await app.store.signedIn(as: "sam")
    try await app.health.ask()
    for runner in ["dana", "sam", "dana"] {
      try await launch().store.forgetAll()
      try await launch().store.signedIn(as: runner)
      #expect(try await launch().health.setup() == .asked)
    }
    #expect(await phone.timesAsked == 2)
  }

  @Test func `a second runner who does not say yes changes nothing for the first`() async throws {
    let app = try await launch("dana", noticing: run())
    try await app.store.hide()
    try await app.store.signedIn(as: "sam")
    try await app.store.forgetAll()
    try await app.store.signedIn(as: "dana")
    #expect(try await app.health.setup() == .asked)
  }

  @Test func `a notification still on screen goes when another runner signs in`() async throws {
    let danas = run()
    let app = try await launch("dana", noticing: danas)
    // The session ended by itself, so nothing was forgotten.
    try await app.store.hide()
    #expect(await phone.shown == [.finishedRun(danas.id)])
    let reads = await phone.timesRead
    try await app.store.signedIn(as: "sam")
    #expect(await phone.shown.isEmpty)
    #expect(try await app.store.open(danas.id) == nil)
    #expect(await phone.timesRead == reads)
  }

  @Test(arguments: [HealthSetup.notAsked, .unavailable])
  func `what iOS has not allowed is not allowed by a yes from before`(setup: HealthSetup) async throws {
    let app = try await launch("dana", noticing: run())
    await phone.isNow(setup)
    #expect(try await app.health.setup() == setup)
  }

  @Test func `a question iOS could not ask is no yes`() async throws {
    let app = launch()
    try await app.store.signedIn(as: "dana")
    await phone.isNow(.asked, canAsk: false)
    await #expect(throws: Failed.self) { try await app.health.ask() }
    #expect(try await app.health.setup() == .notAsked)
  }

  @Test func `with nobody signed in there is no one to ask`() async throws {
    let app = try await launch("dana", noticing: run())
    try await app.store.hide()
    let asked = await phone.timesAsked
    for setup in [HealthSetup.asked, .notAsked] {
      await phone.isNow(setup)
      await #expect(throws: RunsHidden.self) { try await app.health.setup() }
    }
    await phone.isNow(.unavailable)
    #expect(try await app.health.setup() == .unavailable)
    await #expect(throws: RunsHidden.self) { try await app.health.ask() }
    #expect(await phone.timesAsked == asked)
  }
}
