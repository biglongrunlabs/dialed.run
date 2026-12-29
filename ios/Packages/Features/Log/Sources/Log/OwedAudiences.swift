public import DialedPlatform
public import DialedRunStore
public import Foundation
import DialedAPI
import DialedDomain

/// Who may see a run, chosen after a try whose answer was lost.
///
/// That try may have landed, with more people able to see the run than the
/// runner has picked since. So the narrower choice is kept, on the phone too,
/// until the server is known to have nothing wider. It only ever narrows.
///
/// They belong to a runner, as the runs waiting to be logged do: a session that
/// ends keeps them for the same runner, and a sign-out does not.
@MainActor
public final class OwedAudiences: RunOwnership {
  /// Where the choice belongs: a run whose kit may be on it, or a kit.
  enum Place: Codable, Hashable {
    case run(String)
    case kit(String)
  }

  private struct Choice: Codable, Equatable {
    let audience: WritableAudience
    /// What the tries were sent with. Anything else there was chosen
    /// elsewhere since, and stays.
    let tried: Set<WritableAudience>
    let since: Date
    /// Whose it is. Nobody's until the server has said who is signed in.
    var runner: String?
  }

  private struct Kept: Codable {
    var choices: [Place: Choice] = [:]
    /// Who is signed in, as far as is known.
    var runner: String?
    /// They are signing out.
    var isLeaving = false
  }

  /// How long after the choice an earlier try could still land: far longer
  /// than a request is given.
  private static let landing: TimeInterval = 120
  private static let between = Duration.seconds(10)
  private static let turns = 18
  /// How long a sign-out waits for what is owed.
  private static let parting = Duration.seconds(3)

  private var kept: Kept
  private var isTrying = false
  private let file: URL
  private let service: any LogService
  private let clock: any Clock
  private let pause: @Sendable (Duration) async throws -> Void

  /// `file` is where they are kept.
  public init(
    file: URL, service: any LogService, clock: any Clock,
    pause: @escaping @Sendable (Duration) async throws -> Void
  ) {
    self.file = file
    self.service = service
    self.clock = clock
    self.pause = pause
    kept = (try? Data(contentsOf: file))
      .flatMap { try? JSONDecoder().decode(Kept.self, from: $0) } ?? Kept()
  }

  /// Those of whoever is signed in now.
  private var owed: [Place: Choice] {
    kept.choices.filter { $0.value.runner == kept.runner }
  }

  /// The runner's choice now, beside what the tries that may have landed were
  /// sent with. Nothing is owed where none of those is wider.
  func choose(_ audience: WritableAudience, at place: Place, tried: Set<WritableAudience>) {
    guard tried.contains(where: { $0.isWider(than: audience) }) else {
      forget(place)
      return
    }
    keep(Choice(audience: audience, tried: tried, since: clock.now(), runner: kept.runner), at: place)
  }

  /// The audience still to be sent there.
  func audience(at place: Place) -> WritableAudience? {
    owed[place]?.audience
  }

  /// What the tries there were sent with, while one is still to be narrowed.
  func tried(at place: Place) -> Set<WritableAudience> {
    owed[place]?.tried ?? []
  }

  /// Who sees what the server has there once the choice has reached it. An
  /// audience that no try was sent with was chosen elsewhere, and stays.
  func settling(_ audience: WritableAudience, at place: Place) -> WritableAudience {
    guard let choice = owed[place], choice.tried.contains(audience),
          audience.isWider(than: choice.audience)
    else { return audience }
    return choice.audience
  }

  /// The run has a kit, which is where its choice belongs from now on. One made
  /// on the kit itself came later, and stands.
  func move(_ run: String, to kitID: String) {
    guard let choice = owed[.run(run)] else { return }
    kept.choices[.run(run)] = nil
    keep(owed[.kit(kitID)] ?? choice, at: .kit(kitID))
  }

  /// What was sent there last has been answered.
  func forget(_ place: Place) {
    if owed[place] != nil {
      keep(nil, at: place)
    }
  }

  // MARK: Whose they are

  /// Another runner's are dropped, and nobody's are theirs.
  public func signedIn(as runner: String) {
    var choices = kept.choices.filter { $0.value.runner == nil || $0.value.runner == runner }
    for place in choices.keys {
      choices[place]?.runner = runner
    }
    kept = Kept(choices: choices, runner: runner)
    write()
  }

  /// Nobody is signed in. A runner who signed out leaves nothing, and one whose
  /// session ended finds theirs again.
  public func hide() {
    let choices = kept.isLeaving ? [:] : kept.choices.filter { $0.value.runner != nil }
    kept = Kept(choices: choices)
    write()
  }

  /// The runner is signing out. What is owed is sent now or never, and holds
  /// that up for a moment only. `hide()` drops the rest once they are out, so a
  /// sign-out that fails drops nothing.
  @MainActor
  public func forgetAll() async {
    kept.isLeaving = true
    write()
    if owed.isEmpty {
      return
    }
    await withTaskGroup { group in
      group.addTask { await self.send() }
      group.addTask { [pause] in try? await pause(Self.parting) }
      await group.next()
      group.cancelAll()
    }
  }

  // MARK: Sending

  /// Sends what is owed, and again until nothing is or three minutes went by.
  /// The next start of the app goes on with what is left.
  public func keepTrying() async {
    if isTrying {
      return
    }
    isTrying = true
    defer { isTrying = false }
    for _ in 0 ..< Self.turns where !owed.isEmpty {
      await send()
      guard !owed.isEmpty, await (try? pause(Self.between)) != nil else { return }
    }
  }

  /// Sends each once.
  func send() async {
    for (place, choice) in owed {
      do {
        try await narrow(place, to: choice)
        if clock.elapsed(since: choice.since) >= Self.landing {
          settled(choice, at: place)
        }
      } catch {
        // Another failure is tried again at the next turn.
        if problemCode(of: error) == .notFound {
          settled(choice, at: place)
        }
      }
    }
  }

  private func narrow(_ place: Place, to choice: Choice) async throws {
    guard let kitID = try await kitID(at: place) else { return }
    let kit = try await service.kit(kitID)
    let audience = kit.answer.audience
    // The runner may have picked again, or sent it, while this was read.
    guard owed[place] == choice, choice.tried.contains(audience),
          audience.isWider(than: choice.audience)
    else { return }
    try await service.changeKit(
      kitID, to: KitToSend(pieceIDs: kit.pieces.map(\.id), audience: choice.audience),
      revision: kit.revision
    )
  }

  private func kitID(at place: Place) async throws -> String? {
    switch place {
    case let .kit(id): id
    case let .run(id): try await service.kitOptions(for: id).kitID
    }
  }

  private func settled(_ choice: Choice, at place: Place) {
    if owed[place] == choice {
      forget(place)
    }
  }

  private func keep(_ choice: Choice?, at place: Place) {
    kept.choices[place] = choice
    write()
  }

  /// A full phone keeps none, and they are sent for as long as the app runs.
  private func write() {
    if kept.choices.isEmpty {
      try? FileManager.default.removeItem(at: file)
      return
    }
    try? FileManager.default.createDirectory(
      at: file.deletingLastPathComponent(), withIntermediateDirectories: true
    )
    try? JSONEncoder().encode(kept).write(to: file, options: .atomic)
  }
}
