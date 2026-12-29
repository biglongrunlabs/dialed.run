import DialedAPI
import DialedDomain
import DialedTestSupport
import Foundation
@testable import Log
import Testing

/// A narrower choice made after a try whose answer was lost reaches the server,
/// and nothing there is ever made wider.
@MainActor
final class OwedAudiencesTests {
  private let service = ToldService()
  private let clock = SettableClock(Date(timeIntervalSince1970: 1_788_001_440))
  private let pauses = Tally()
  private let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  private let run = OwedAudiences.Place.run("R1")
  private let kit = OwedAudiences.Place.kit("K1")

  deinit {
    try? FileManager.default.removeItem(at: folder)
  }

  /// One start of the app.
  private func start(
    pausing: (@Sendable () async throws -> Void)? = nil
  ) -> OwedAudiences {
    let pause: @Sendable (Duration) async throws -> Void = { [pauses] _ in
      pauses.add()
      try await pausing?()
    }
    return OwedAudiences(
      file: folder.appending(path: "Runner/audiences"), service: service, clock: clock, pause: pause
    )
  }

  /// What the server has on the run.
  private func has(_ audience: WritableAudience, revision: Int = 3) {
    service.tell {
      $0.options = [.success(.test(kitID: "K1"))]
      $0.kit = .success(.test(
        answer: KitAnswer(audience: audience), pieces: [.test("P1"), .test("P2")], revision: revision
      ))
    }
  }

  private func change(to audience: WritableAudience) -> ToldService.Change {
    .init(id: "K1", kit: KitToSend(pieceIDs: ["P1", "P2"], audience: audience), revision: 3)
  }

  @Test func `a kit that landed is narrowed to the choice, with its own pieces`() async {
    has(.world)
    let owed = start()
    owed.choose(.runners, at: run, tried: [.world])
    #expect(owed.audience(at: run) == .runners)
    await owed.send()
    #expect(service.now.changed == [change(to: .runners)])
    #expect(service.now.asked == ["options R1", "kit K1"])
  }

  @Test func `a kit that is known is asked for by itself`() async {
    has(.runners)
    let owed = start()
    owed.choose(.private, at: kit, tried: [.runners])
    await owed.send()
    #expect(service.now.changed == [change(to: .private)])
    #expect(service.now.asked == ["kit K1"])
  }

  @Test(arguments: [
    (WritableAudience.runners, [WritableAudience.runners]), (.world, [.runners]), (.private, [.private]),
    (.private, [])
  ])
  func `nothing is owed where no try was wider`(
    audience: WritableAudience, tried: [WritableAudience]
  ) async {
    has(.world)
    let owed = start()
    owed.choose(.private, at: run, tried: [.world])
    owed.choose(audience, at: run, tried: Set(tried))
    #expect(owed.audience(at: run) == nil)
    await owed.keepTrying()
    #expect(service.now.asked.isEmpty)
    #expect(pauses.count == 0)
  }

  @Test(arguments: [WritableAudience.private, .world])
  func `what no try sent was chosen elsewhere, and stays`(there: WritableAudience) async {
    has(there)
    let owed = start()
    owed.choose(.private, at: run, tried: [.runners])
    await owed.send()
    #expect(service.now.changed.isEmpty)
  }

  @Test func `it is kept until no earlier try can land any more`() async {
    service.tell { $0.options = [.success(.test())] }
    let owed = start()
    owed.choose(.private, at: run, tried: [.runners])
    clock.time += 119
    await owed.send()
    #expect(owed.audience(at: run) == .private)
    // Now one has.
    has(.runners)
    await owed.send()
    #expect(service.now.changed == [change(to: .private)])
    has(.private)
    clock.time += 1
    await owed.send()
    #expect(owed.audience(at: run) == nil)
    #expect(service.now.changed.count == 1)
  }

  @Test func `one that did not get through outlives the app`() async {
    let owed = start()
    owed.choose(.private, at: run, tried: [.runners])
    owed.choose(.private, at: .kit("K2"), tried: [.world])
    clock.time += 500
    await owed.keepTrying()
    #expect(pauses.count == 18)
    has(.runners)
    let next = start()
    #expect(next.audience(at: run) == .private)
    #expect(next.audience(at: .kit("K2")) == .private)
    await next.keepTrying()
    #expect(service.now.changed == [change(to: .private)])
    #expect(start().audience(at: run) == nil)
    #expect(start().audience(at: .kit("K2")) == nil)
  }

  @Test func `it goes on once there is a connection`() async {
    let owed = start { [service, clock] in
      clock.time += 60
      service.tell {
        $0.options = [.success(.test(kitID: "K1"))]
        $0.kit = .success(.test(pieces: [.test("P1"), .test("P2")]))
      }
    }
    owed.choose(.private, at: run, tried: [.runners])
    await owed.keepTrying()
    #expect(service.now.changed.first == change(to: .private))
    #expect(owed.audience(at: run) == nil)
    #expect(pauses.count == 2)
  }

  @Test func `it is sent by one loop at a time, and by the next when that has ended`() async {
    let loop = Again()
    let owed = start { await loop.run() }
    loop.work = { await owed.keepTrying() }
    owed.choose(.private, at: run, tried: [.runners])
    await owed.keepTrying()
    #expect(pauses.count == 18)
    await owed.keepTrying()
    #expect(pauses.count == 36)
  }

  @Test func `a loop that is cancelled stops`() async {
    let owed = start { throw CancellationError() }
    owed.choose(.private, at: run, tried: [.runners])
    await owed.keepTrying()
    #expect(pauses.count == 1)
    #expect(owed.audience(at: run) == .private)
  }

  @Test func `a run that is gone owes nothing`() async {
    service.tell { $0.options = [.failure(refused("NOT_FOUND"))] }
    let owed = start()
    owed.choose(.private, at: run, tried: [.runners])
    await owed.send()
    #expect(owed.audience(at: run) == nil)
  }

  @Test func `a change that was refused is tried again`() async {
    has(.runners)
    service.tell { $0.change = .failure(refused("CONFLICT")) }
    let owed = start()
    owed.choose(.private, at: run, tried: [.runners])
    clock.time += 500
    await owed.send()
    #expect(owed.audience(at: run) == .private)
    service.tell { $0.change = .success(()) }
    await owed.send()
    #expect(service.now.changed.count == 2)
    #expect(owed.audience(at: run) == nil)
  }

  @Test func `what was sent since is not sent again`() async {
    has(.runners)
    let owed = start()
    owed.choose(.private, at: run, tried: [.runners])
    owed.forget(run)
    await owed.send()
    await start().send()
    #expect(service.now.asked.isEmpty)
    #expect(!isKept)
  }

  private var isKept: Bool {
    FileManager.default.fileExists(atPath: folder.path() + "/Runner/audiences")
  }
}

extension OwedAudiencesTests {
  // MARK: Whose they are

  @Test func `a session that ended keeps them for the same runner`() async {
    has(.runners)
    let owed = start()
    owed.signedIn(as: "A")
    owed.choose(.private, at: run, tried: [.runners])
    owed.hide()
    #expect(owed.audience(at: run) == nil)
    await owed.send()
    // Also over a new start, with nobody signed in.
    let next = start()
    next.hide()
    await next.send()
    #expect(service.now.asked.isEmpty)
    next.signedIn(as: "A")
    #expect(next.audience(at: run) == .private)
    await next.send()
    #expect(service.now.changed == [change(to: .private)])
  }

  @Test func `another runner's are dropped`() {
    let owed = start()
    owed.signedIn(as: "A")
    owed.choose(.private, at: run, tried: [.runners])
    owed.hide()
    owed.signedIn(as: "B")
    owed.hide()
    owed.signedIn(as: "A")
    #expect(owed.audience(at: run) == nil)
    #expect(!isKept)
  }

  @Test func `one made before it is known who is signed in is theirs`() {
    let owed = start()
    owed.choose(.private, at: run, tried: [.runners])
    owed.signedIn(as: "A")
    #expect(owed.audience(at: run) == .private)
    owed.hide()
    owed.signedIn(as: "A")
    #expect(owed.audience(at: run) == .private)
    // Nobody's when the session ends, so there is nobody to keep it for.
    owed.hide()
    owed.choose(.private, at: kit, tried: [.runners])
    owed.hide()
    owed.signedIn(as: "A")
    #expect(owed.audience(at: kit) == nil)
    #expect(owed.audience(at: run) == .private)
  }

  @Test func `signing out sends what is owed first, and leaves nothing`() async {
    has(.runners)
    // The wait is given up once it is sent.
    let owed = start { try await Task.sleep(for: .seconds(3600)) }
    owed.signedIn(as: "A")
    owed.choose(.private, at: run, tried: [.runners])
    await owed.forgetAll()
    #expect(service.now.changed == [change(to: .private)])
    #expect(pauses.count == 1)
    // The app was closed in the middle of it.
    let next = start()
    next.hide()
    #expect(!isKept)
    next.signedIn(as: "A")
    #expect(next.audience(at: run) == nil)
  }

  @Test func `a send that takes long does not hold a sign-out up`() async {
    has(.runners)
    service.tell { $0.duringChange = { try? await Task.sleep(for: .seconds(3600)) } }
    let owed = start()
    owed.choose(.private, at: run, tried: [.runners])
    await owed.forgetAll()
    #expect(pauses.count == 1)
  }

  @Test func `signing out with nothing owed waits for nothing`() async {
    let owed = start()
    owed.signedIn(as: "A")
    await owed.forgetAll()
    #expect(pauses.count == 0)
    #expect(service.now.asked.isEmpty)
  }

  @Test func `a sign-out that failed drops nothing`() async {
    let owed = start()
    owed.signedIn(as: "A")
    owed.choose(.private, at: run, tried: [.runners])
    await owed.forgetAll()
    owed.signedIn(as: "A")
    owed.hide()
    owed.signedIn(as: "A")
    #expect(owed.audience(at: run) == .private)
  }

  // MARK: From the run to its kit

  @Test func `a run's choice goes to its kit, unless the kit has one`() {
    let owed = start()
    owed.move("R1", to: "K1")
    #expect(owed.audience(at: kit) == nil)
    owed.choose(.private, at: run, tried: [.runners])
    owed.move("R1", to: "K1")
    #expect(owed.audience(at: run) == nil)
    #expect(owed.audience(at: kit) == .private)
    owed.choose(.private, at: run, tried: [.world])
    owed.choose(.runners, at: kit, tried: [.world])
    owed.move("R1", to: "K1")
    #expect(owed.audience(at: run) == nil)
    #expect(owed.audience(at: kit) == .runners)
  }

  @Test func `what the server has is shown as it will be`() {
    let owed = start()
    #expect(owed.settling(.world, at: kit) == .world)
    owed.choose(.runners, at: kit, tried: [.world, .private])
    #expect(owed.settling(.world, at: kit) == .runners)
    #expect(owed.settling(.private, at: kit) == .private)
    owed.choose(.private, at: kit, tried: [.runners])
    #expect(owed.settling(.world, at: kit) == .world)
  }
}

/// Work done from inside what is being tested.
@MainActor
private final class Again {
  var work: () async -> Void = {}

  func run() async {
    await work()
  }
}
