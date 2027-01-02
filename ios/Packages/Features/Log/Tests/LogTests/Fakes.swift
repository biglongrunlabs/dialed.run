import DialedAPI
import DialedDomain
import DialedTestSupport
import Foundation
import Log
import Synchronization

/// Answers as told, and keeps what it was sent. What it has no answer for
/// fails as a dropped connection does.
final class ToldService: LogService {
  struct Told {
    /// Taken in turn, and the last one kept.
    var options: [Result<KitOptions, APIFailure>] = []
    var units = Units(temperature: .fahrenheit, distance: .miles)
    var suggestion: Result<SuggestedKit?, APIFailure> = .failure(.unreachable)
    var attach: Result<String, any Error> = .success("K1")
    /// None is the kit attached last, as the server would have it.
    var kit: Result<Kit, any Error>?
    var submit: Result<Void, any Error> = .success(())
    var record: BandRecord?
    var counts: [Verdict: Int]?
    var wear: BandWear?
    var isCounted: Result<Bool, APIFailure> = .failure(.unreachable)
    var isConfirmed: Result<Bool, APIFailure> = .failure(.unreachable)
    /// Runs while an attach or a verdict is on its way.
    var during: (@Sendable () async -> Void)?
    /// Runs while a change of a kit is on its way.
    var duringChange: (@Sendable () async -> Void)?
    /// Runs while the wear Noted is written from is read.
    var duringWear: (@Sendable () async -> Void)?

    var attached: [[String]] = []
    var audiences: [WritableAudience] = []
    var change: Result<Void, any Error> = .success(())
    var changed: [Change] = []
    var submitted: [VerdictToSend] = []
    var asked: [String] = []
  }

  struct Change: Equatable {
    let id: String
    let kit: KitToSend
    let revision: Int
  }

  private let told: Mutex<Told>

  init(_ told: Told = Told()) {
    self.told = Mutex(told)
  }

  var now: Told {
    told.withLock(\.self)
  }

  func tell(_ change: (inout Told) -> Void) {
    told.withLock { change(&$0) }
  }

  func kitOptions(for runID: String) async throws -> KitOptions {
    try told.withLock { told in
      told.asked.append("options \(runID)")
      let next = told.options.first ?? .failure(.unreachable)
      if told.options.count > 1 {
        told.options.removeFirst()
      }
      return next
    }.get()
  }

  func suggestedKit(for runID: String) async throws -> SuggestedKit? {
    try told.withLock { told in
      told.asked.append("suggested \(runID)")
      return told.suggestion
    }.get()
  }

  func attachKit(_ kit: KitToSend, to runID: String, key: String) async throws -> String {
    let (answer, during) = told.withLock { told in
      told.attached.append([runID, key] + kit.pieceIDs)
      told.audiences.append(kit.audience)
      return (told.attach, told.during)
    }
    await during?()
    return try answer.get()
  }

  func changeKit(_ id: String, to kit: KitToSend, revision: Int) async throws {
    let (answer, during) = told.withLock { told in
      told.changed.append(Change(id: id, kit: kit, revision: revision))
      return (told.change, told.duringChange)
    }
    await during?()
    try answer.get()
  }

  func kit(_ id: String) async throws -> Kit {
    try told.withLock { told in
      told.asked.append("kit \(id)")
      if let kit = told.kit {
        return kit
      }
      guard let pieces = told.attached.last?.dropFirst(2), let audience = told.audiences.last else {
        return .failure(APIFailure.unreachable)
      }
      return .success(.test(
        answer: KitAnswer(audience: audience), pieces: pieces.map(KitPiece.test)
      ))
    }.get()
  }

  func submitVerdict(_ verdict: VerdictToSend, on _: String) async throws {
    let (answer, during) = told.withLock { told in
      told.submitted.append(verdict)
      return (told.submit, told.during)
    }
    await during?()
    try answer.get()
  }

  func record(of _: String, in _: Band) async throws -> BandRecord {
    try known(now.record)
  }

  func verdicts(in _: Band, except _: String) async throws -> [Verdict: Int] {
    try known(now.counts)
  }

  func wear(of pieceID: String, in band: Band) async throws -> BandWear {
    let (answer, during) = told.withLock { told in
      told.asked.append("wear \(pieceID) \(band.floorC)")
      return (told.wear, told.duringWear)
    }
    await during?()
    return try known(answer)
  }

  func countsInTotals() async throws -> Bool {
    try now.isCounted.get()
  }

  func units() async throws -> Units {
    now.units
  }

  func account() async throws -> Account {
    try Account(id: "U1", email: "dana@example.com", isEmailConfirmed: now.isConfirmed.get())
  }

  private func known<Answer>(_ answer: Answer?) throws -> Answer {
    guard let answer else { throw APIFailure.unreachable }
    return answer
  }
}

extension OwedAudiences {
  /// For what does not look at it: kept in a file of its own.
  static func test(_ service: ToldService) -> OwedAudiences {
    OwedAudiences(
      file: FileManager.default.temporaryDirectory.appending(path: UUID().uuidString),
      service: service, clock: FixedClock(Date(timeIntervalSince1970: 1_788_001_440))
    ) { _ in throw CancellationError() }
  }
}

/// A run that keeps what it was told.
final class ToldRun: RunBeingLogged {
  struct State {
    var run: Result<RunToLog?, any Error>
    var send: Result<String?, any Error> = .success("R1")
    var said: [String] = []
    var during: (@Sendable () async -> Void)?
    var whenAttached: (@Sendable () async -> Void)?
  }

  private let state: Mutex<State>

  init(id: String? = "R1", kitID: String? = nil) {
    state = Mutex(State(run: .success(Self.run(id: id, kitID: kitID))))
  }

  static func run(id: String?, kitID: String? = nil) -> RunToLog {
    RunToLog(day: .test, duration: RunDuration(seconds: 2700), id: id, kitID: kitID)
  }

  var said: [String] {
    state.withLock(\.said)
  }

  func tell(_ change: (inout State) -> Void) {
    state.withLock { change(&$0) }
  }

  func open() async throws -> RunToLog? {
    let (answer, during) = state.withLock { state in
      state.said.append("open")
      return (state.run, state.during)
    }
    await during?()
    return try answer.get()
  }

  func send(_ distance: Distance) async throws -> String? {
    let (answer, during) = state.withLock { state in
      state.said.append("send \(Int(distance.metres.rounded()))")
      return (state.send, state.during)
    }
    await during?()
    return try answer.get()
  }

  func whenAttached(_ work: @escaping @Sendable () async -> Void) {
    tell { $0.whenAttached = work }
  }

  func attached(kitID: String) async {
    let work = state.withLock { state in
      state.said.append("attached \(kitID)")
      return state.whenAttached
    }
    await work?()
  }

  func savedVerdict() async {
    state.withLock { $0.said.append("saved") }
  }
}

/// Photos held for a kit: as many go, each time they are sent, as it is told.
@MainActor
final class ToldPhotos {
  var held = 0
  /// Taken in turn, and then all go.
  var going: [Int] = []
  /// Runs while they are on their way.
  var during: () async -> Void = {}
  private(set) var sent: [String] = []
  private(set) var isDiscarded = false

  nonisolated init() {}

  var asked: KitPhotos {
    KitPhotos(held: { self.held }, send: { kitID in
      self.sent.append("\(self.held) to \(kitID)")
      await self.during()
      self.held -= self.going.isEmpty ? self.held : self.going.removeFirst()
      return self.held == 0
    }, discard: { self.isDiscarded = true })
  }
}

/// Counts what it was asked for.
final class Tally: Sendable {
  private let counted = Mutex(0)

  var count: Int {
    counted.withLock(\.self)
  }

  func add() {
    counted.withLock { $0 += 1 }
  }
}

func refused(_ code: String) -> APIFailure {
  let body = #"{"code":"\#(code)","status":400,"title":"No"}"#
  return APIFailure(status: 400, contentType: "application/problem+json", body: Data(body.utf8))
}

/// The session is over, for the server.
let ended = refused("AUTH_REQUIRED")

extension RunDay {
  static let test = RunDay(
    startedAt: Date(timeIntervalSince1970: 1_788_001_440), observedZone: "America/Chicago",
    runnerZone: nil
  )
}

extension RunConditions {
  static let test = RunConditions(
    temperature: .init(celsius: 5), feelsLike: .init(celsius: 3), sky: .damp,
    coldest: .init(celsius: -1), warmest: .init(celsius: 4), isProviders: true
  )
}

extension KitOption {
  static func test(_ id: String, isMatch: Bool = true) -> KitOption {
    KitOption(id: id, name: "Piece \(id)", brand: nil, kind: "Tee", isMatch: isMatch, photo: nil)
  }
}

extension KitOptions {
  static func test(
    conditions: RunConditions? = .test, isWeatherPending: Bool = false, kitID: String? = nil,
    audience: WritableAudience = .runners, groups: [KitGroup] = [
      KitGroup(name: "tops", pieces: [.test("P1"), .test("P2"), .test("P3", isMatch: false)]),
      KitGroup(name: "hands_head", pieces: [.test("P4", isMatch: false)])
    ]
  ) -> KitOptions {
    KitOptions(
      distance: .init(metres: 9978), conditions: conditions, isWeatherPending: isWeatherPending,
      kitID: kitID, audience: audience, groups: groups
    )
  }
}

extension Kit {
  static func test(
    conditions: RunConditions? = .test, answer: KitAnswer = KitAnswer(audience: .runners),
    pieces: [KitPiece] = [
      KitPiece(id: "P1", name: "Rover", category: "top", layer: "mid"),
      KitPiece(id: "P2", name: "Pegasus", category: "shoes", layer: nil)
    ],
    watchRating: Int? = nil, revision: Int = 3
  ) -> Kit {
    Kit(
      id: "K1", day: .test, distance: .init(metres: 9978), conditions: conditions, pieces: pieces,
      answer: answer, watchRating: watchRating, revision: revision
    )
  }
}
