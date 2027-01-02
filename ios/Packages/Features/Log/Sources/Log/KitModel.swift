public import DialedDesignCore
public import DialedDomain
public import Observation
import DialedAPI
import Foundation

/// What the runner wore (A2): the kit they most likely wore, and the closet
/// against the run's conditions.
@MainActor
@Observable
public final class KitModel: ChoosesAudience {
  public enum Suggestion: Equatable, Sendable {
    /// The weather is on its way, and a suggestion with it.
    case onItsWay
    case checking
    case none
    case kit(SuggestedKit, pieces: [KitOption])
  }

  struct Attached {
    let id: String
    let kit: KitToSend
  }

  private static let wait = Duration.seconds(180)
  private static let poll = Duration.seconds(10)

  public private(set) var options: KitOptions
  public private(set) var suggestion: Suggestion
  /// False once Change has put the suggestion's pieces in the picker.
  public private(set) var isSuggestionOpen = true
  /// In the order they were picked, which is the order they are sent in.
  public private(set) var picked: [String] = []
  /// Next was pressed with nothing picked.
  public private(set) var needsAPiece = false
  /// Counts those presses, so that each is said.
  public private(set) var asks = 0
  /// Whether only what suits the run's conditions is shown.
  public var isFiltered: Bool
  public private(set) var attaching = ControlModel()
  /// A try may have landed, whatever came back.
  public private(set) var mayBeSaved = false
  /// The page of the website that is open over this screen.
  public var page: WebPage?

  /// How often sending has ended with the runner still here, and something to
  /// tell them: the kit did not go, or a photo of it did not.
  public private(set) var stops = 0

  private var isLooking = false
  /// The kit as the server has it from here, once it does. Its photos may still
  /// be here.
  private(set) var attached: Attached?
  /// What is being sent is the kit, and not its photos.
  private(set) var isKitOnItsWay = false
  /// Only the verdict is still to open.
  private(set) var isDone = false
  /// The runner discarded it, perhaps while it was on its way.
  private var isDiscarded = false
  /// Pressed on this screen, so shown still once unpicked: a tile never goes
  /// from under a finger.
  private var pressed: Set<String> = []
  /// The audience the runner picked here. Until then it is their default.
  private(set) var chosen: WritableAudience?
  /// It stays as the screen showed it first, whatever is read later.
  private var usual: WritableAudience
  private var sharing: Sharing
  private let runID: String
  private let sender: KitSender
  private let context: LogContext
  let photos: KitPhotos
  private let onAttached: @MainActor (String) async -> Void
  private let onDone: @MainActor (String) async -> Void

  /// `onAttached` hears of the kit as soon as the run has it, and `onDone` once
  /// its photos are there too.
  init(
    options: KitOptions, sharing: Sharing, runID: String,
    makeKey: @escaping @Sendable () -> String, context: LogContext, photos: KitPhotos,
    onAttached: @escaping @MainActor (String) async -> Void,
    onDone: @escaping @MainActor (String) async -> Void
  ) {
    self.options = options
    self.sharing = sharing
    usual = options.audience
    self.runID = runID
    let place = OwedAudiences.Place.run(runID)
    sender = KitSender(
      runID: runID, tried: context.owed.tried(at: place), service: context.service, makeKey: makeKey
    )
    // Where a choice is still owed, what is shown counts as picked here: an
    // earlier try may yet land with a wider one.
    chosen = context.owed.audience(at: place).map {
      options.audience.isWider(than: $0) ? $0 : options.audience
    }
    self.context = context
    self.photos = photos
    self.onAttached = onAttached
    self.onDone = onDone
    suggestion = options.isWeatherPending ? .onItsWay : .checking
    isFiltered = options.conditions != nil
  }

  public var units: Units {
    context.units
  }

  public var isClosetEmpty: Bool {
    options.groups.isEmpty
  }

  /// The groups in the order the server gives them, with what each shows now.
  public var groups: [PickerGroup] {
    options.groups.map { group in
      PickerGroup(
        name: group.name, pieces: group.pieces, shown: group.pieces.filter(isShown),
        picked: group.pieces.count { picked.contains($0.id) }
      )
    }
  }

  // MARK: Who sees it

  public var canShare: Bool {
    sharing.canShare
  }

  public var audience: WritableAudience {
    canShare ? chosen ?? usual : .private
  }

  public var totals: TotalsSetting {
    sharing.totals
  }

  public func share(with audience: WritableAudience) {
    if attaching.isSending {
      return
    }
    if canShare {
      chosen = audience
      owe()
    } else {
      confirmEmail()
    }
  }

  private var place: OwedAudiences.Place {
    .run(runID)
  }

  /// The narrower audience that reaches the run later, if an earlier try
  /// turns out to have landed.
  var owed: WritableAudience? {
    context.owed.audience(at: place)
  }

  /// A kit that is on, as this screen knows it, is changed by Next alone.
  private func owe() {
    if isAttached, !mayBeSaved {
      context.owed.forget(place)
    } else {
      context.owed.choose(audience, at: place, tried: sender.tried)
    }
  }

  // MARK: The suggestion

  /// The screen appeared. It waits for the weather, then finds the suggestion;
  /// the picker needs neither.
  public func start() async {
    if await weatherSettled() {
      await look()
    }
  }

  private func look() async {
    guard suggestion == .checking, !isLooking else { return }
    isLooking = true
    defer { isLooking = false }
    let found = try? await context.service.suggestedKit(for: runID)
    if Task.isCancelled {
      return
    }
    // A piece retired since is left out: the picker has it no more, and an
    // attach refuses it.
    let known = options.groups.flatMap(\.pieces)
    let pieces = (found?.pieceIDs ?? []).compactMap { id in known.first { $0.id == id } }
    suggestion = found.map { .kit($0, pieces: pieces) } ?? .none
  }

  /// That's it.
  public func acceptSuggestion() async {
    await attach(suggestedIDs)
  }

  /// Change: the suggestion's pieces are picked, to be added to or taken from.
  public func changeSuggestion() {
    if attaching.isSending {
      return
    }
    picked = suggestedIDs
    isSuggestionOpen = false
    needsAPiece = false
  }

  private var suggestedIDs: [String] {
    guard case let .kit(_, pieces) = suggestion else { return [] }
    return pieces.map(\.id)
  }

  /// False when it was cancelled.
  private func weatherSettled() async -> Bool {
    var waited = Duration.zero
    while options.isWeatherPending, waited < Self.wait {
      guard await (try? context.pause(Self.poll)) != nil else { return false }
      waited += Self.poll
      // A read that failed is asked again at the next turn.
      if let latest = try? await context.service.kitOptions(for: runID) {
        take(latest)
      }
    }
    return true
  }

  private func take(_ latest: KitOptions) {
    let hadNoWeather = options.conditions == nil
    replaceOptions(with: latest)
    if latest.isWeatherPending {
      return
    }
    suggestion = .checking
    if hadNoWeather {
      isFiltered = latest.conditions != nil
    }
  }

  // MARK: The picker

  /// What was sent can no longer be changed here.
  public func toggle(_ pieceID: String) {
    if attaching.isSending {
      return
    }
    pressed.insert(pieceID)
    needsAPiece = false
    if picked.contains(pieceID) {
      picked.removeAll { $0 == pieceID }
    } else {
      picked.append(pieceID)
    }
  }

  public func isPicked(_ pieceID: String) -> Bool {
    picked.contains(pieceID)
  }

  public func addPiece() {
    page = .addPiece
  }

  /// A page of the website closed, and may have added a piece, or changed who
  /// can see a run.
  public func reload() async {
    let couldShare = canShare
    await reloadOptions()
    sharing = await sharing.latest(from: context.service)
    if !couldShare {
      // What the server said before was for a runner who could not.
      usual = options.audience
    }
    await look()
  }

  private func reloadOptions() async {
    guard let latest = try? await context.service.kitOptions(for: runID) else { return }
    if options.isWeatherPending {
      take(latest)
    } else {
      replaceOptions(with: latest)
    }
  }

  /// A piece that has left the closet goes from the picks too: the picker has
  /// it no more, and an attach refuses it.
  private func replaceOptions(with latest: KitOptions) {
    options = latest
    let known = Set(latest.groups.flatMap(\.pieces).map(\.id))
    picked.removeAll { !known.contains($0) }
    if case let .kit(kit, pieces) = suggestion {
      suggestion = .kit(kit, pieces: pieces.filter { known.contains($0.id) })
    }
  }

  private func isShown(_ piece: KitOption) -> Bool {
    !isFiltered || staysFiltered(piece)
  }

  /// Whether a list that is filtered shows it.
  public func staysFiltered(_ piece: KitOption) -> Bool {
    piece.isMatch || picked.contains(piece.id) || pressed.contains(piece.id)
  }
}

// MARK: Next

public extension KitModel {
  func next() async {
    await attach(picked)
  }

  /// The runner gave up what is here. What is on its way may still arrive, and
  /// nothing is sent after it.
  func discard() {
    isDiscarded = true
    photos.discard()
  }

  private func attach(_ pieceIDs: [String]) async {
    if pieceIDs.isEmpty {
      needsAPiece = true
      asks += 1
      return
    }
    needsAPiece = false
    guard attaching.begin() else { return }
    // So for a suggestion too: what stays here is the kit that was sent, and
    // Try again sends it.
    picked = pieceIDs
    isKitOnItsWay = true
    defer { isKitOnItsWay = false }
    let typist = context.drafts.typist
    do {
      if sharing.email == .unknown {
        // A runner who cannot share is shown so before anything is sent.
        sharing = await sharing.latest(from: context.service)
      }
      let kit = KitToSend(pieceIDs: pieceIDs, audience: audience)
      let chosen = canShare ? chosen : nil
      let kitID = try await attach(kit, chosen: chosen, for: typist)
      try check(typist)
      let isAllSent = await photos.send(kitID)
      try check(typist)
      if isAllSent {
        isDone = true
        await onDone(kitID)
      } else {
        stops += 1
      }
      attaching.finish()
    } catch is CancellationError {
      attaching.finish()
    } catch {
      // An audience the kit has was tried too, and says nothing of this try.
      mayBeSaved = isAttached ? mayBeSaved || mayHaveLanded(error) : !sender.tried.isEmpty
      stops += 1
      owe()
      if problemCode(of: error) == .conflict {
        await reloadOptions()
      }
      let failure = LogFailure(error)
      attaching.fail(because: failure.cause, canRetry: failure.canRetry)
      await context.notice(error)
    }
  }

  /// Answers the kit's id. One that is there as it is picked now is not sent
  /// again: only its photos are still to go.
  private func attach(
    _ kit: KitToSend, chosen: WritableAudience?, for typist: Drafts.Typist
  ) async throws -> String {
    if let attached, attached.kit == kit, !mayBeSaved {
      isKitOnItsWay = false
      return attached.id
    }
    // Its answer may be lost, also with the app.
    context.owed.choose(kit.audience, at: place, tried: sender.tried)
    let kitID = try await context.drafts.sending {
      try check(typist)
      return try await sender.send(kit, chosen: chosen)
    }
    attached = Attached(id: kitID, kit: kit)
    isKitOnItsWay = false
    mayBeSaved = false
    context.owed.forget(place)
    await onAttached(kitID)
    return kitID
  }

  /// Throws where the runner gave it up, or is gone.
  private func check(_ typist: Drafts.Typist) throws {
    if isDiscarded {
      throw CancellationError()
    }
    try context.drafts.check(typist)
  }
}
