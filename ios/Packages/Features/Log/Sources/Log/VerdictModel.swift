public import DialedDesignCore
public import DialedDomain
public import Observation
import DialedAPI

/// How a kit felt (A3), then Noted.
@MainActor
@Observable
public final class VerdictModel: ChoosesAudience {
  /// What the server says of the runner beside the kit. Each part may be
  /// missing, and none is waited on by the verdict.
  struct Beside: Sendable {
    var record: BandRecord?
    var counts: [Verdict: Int]?
    var sharing = Sharing()
  }

  public private(set) var kit: Kit
  public private(set) var answer: KitAnswer
  /// Log it was pressed with no verdict.
  public private(set) var needsAVerdict = false
  /// Counts those presses, so that each is said.
  public private(set) var asks = 0
  public private(set) var saving = ControlModel()
  /// A try may have landed, whatever came back.
  public private(set) var mayBeSaved = false
  /// The answer is saved, and can no longer be changed here.
  public private(set) var isNoted = false
  /// What the save moved. None where it could not be read.
  public private(set) var noted: Forms?
  /// The page of the website that is open over this screen.
  public var page: WebPage?

  private let context: LogContext
  private let band: Band?
  private var beside: Beside
  private var hasLooked = false
  private var hasPickedEffort = false
  /// The answer has reached the server, and Noted is still to be written.
  private var isSaved = false
  /// The kit is newer than the one this screen read.
  private var isStale = false
  /// The audiences the run may have now, once a try may have landed.
  private var tried: Set<WritableAudience>
  private let onSaved: @MainActor () async -> Void

  init(
    kit: Kit, beside: Beside = Beside(), context: LogContext, onSaved: @escaping @MainActor () async -> Void
  ) {
    self.kit = kit
    self.beside = beside
    self.context = context
    self.onSaved = onSaved
    let place = OwedAudiences.Place.kit(kit.id)
    tried = context.owed.tried(at: place)
    var answer = kit.answer
    answer.audience = context.owed.settling(answer.audience, at: place)
    self.answer = answer
    band = kit.band
  }

  public var units: Units {
    context.units
  }

  /// The screen appeared, with the verdict there to give. What is known beside
  /// it is read together, and each part left out where it fails.
  public func start() async {
    if hasLooked {
      return
    }
    let service = context.service
    let id = kit.id
    async let record = band.asyncMap { try? await service.record(of: id, in: $0) }
    async let counts = band.asyncMap { try? await service.verdicts(in: $0, except: id) }
    async let sharing = beside.sharing.latest(from: service)
    let found = await Beside(record: record, counts: counts, sharing: sharing)
    if Task.isCancelled {
      return
    }
    hasLooked = true
    beside.counts = found.counts
    beside.sharing = found.sharing
    if !isChanged, !isLocked {
      // It orders the answers offered, which never move once one is given.
      beside.record = found.record
    }
  }

  /// Whether closing would lose an answer. An audience that is owed is not
  /// lost.
  public var isChanged: Bool {
    var kept = kit.answer
    kept.audience = context.owed.settling(kept.audience, at: place)
    return !isSaved && answer != kept
  }

  /// What is asked before this screen goes. Nothing where there is nothing to
  /// lose.
  public var closeQuestion: CloseQuestion? {
    if isUnsure {
      return CloseQuestion(owed: owed)
    }
    return isChanged ? CloseQuestion(.log(.discardAnswers)) : nil
  }

  /// Whether what was sent may be saved, as far as this screen knows.
  var isUnsure: Bool {
    !isSaved && (mayBeSaved || saving.isSending)
  }

  /// What was sent is what Noted shows, so it cannot change on the way.
  private var isLocked: Bool {
    isNoted || saving.isSending
  }

  // MARK: The verdict

  public func choose(_ verdict: Verdict) {
    if isLocked {
      return
    }
    answer.verdict = verdict
    needsAVerdict = false
  }

  /// The runner's verdicts in this run's band, with this one once it is saved.
  public var history: BandHistory? {
    guard let band, var counts = beside.counts else { return nil }
    if isNoted, let verdict = answer.verdict, kit.conditions?.band(judged: verdict) == band {
      counts[verdict, default: 0] += 1
    }
    return BandHistory(band: band.forms(in: units.temperature), counts: counts)
  }

  // MARK: Anything specific

  public var chips: [Chip] {
    let nothing = BandRecord(pieces: [:], tags: [:])
    return Chips.suggested(for: answer, on: kit.pieces, given: beside.record ?? nothing)
  }

  public func isChosen(_ chip: Chip) -> Bool {
    switch chip {
    case let .flag(id, flag): answer.flags[id] == flag
    case let .tag(tag): answer.tags.contains(tag)
    }
  }

  public func toggle(_ chip: Chip) {
    switch chip {
    case let .flag(id, flag): setFlag(isChosen(chip) ? nil : flag, on: id)
    case let .tag(tag): toggle(tag)
    }
  }

  public func setFlag(_ flag: PieceFlag?, on pieceID: String) {
    if isLocked {
      return
    }
    answer.flags[pieceID] = flag
  }

  public func toggle(_ tag: EntryTag) {
    if isLocked {
      return
    }
    answer.tags.formSymmetricDifference([tag])
  }

  // MARK: Effort

  public func pick(_ effort: Effort) {
    if isLocked {
      return
    }
    answer.effort = effort
    hasPickedEffort = true
  }

  /// What the watch rated the run, until the runner says otherwise.
  public var watchRating: Int? {
    hasPickedEffort ? nil : kit.watchRating
  }

  // MARK: Who sees it

  public var canShare: Bool {
    beside.sharing.canShare
  }

  public var audience: WritableAudience {
    canShare ? answer.audience : .private
  }

  public var totals: TotalsSetting {
    beside.sharing.totals
  }

  public func share(with audience: WritableAudience) {
    if isLocked {
      return
    }
    if canShare {
      answer.audience = audience
      owe()
    } else {
      confirmEmail()
    }
  }

  private var place: OwedAudiences.Place {
    .kit(kit.id)
  }

  /// The narrower audience that reaches the kit later, if an earlier try
  /// turns out to have landed.
  var owed: WritableAudience? {
    context.owed.audience(at: place)
  }

  private func owe() {
    context.owed.choose(audience, at: place, tried: tried)
  }

  /// A page of the website closed, and may have changed what it was opened
  /// for. What could not be read stays as it was.
  public func reload() async {
    beside.sharing = await beside.sharing.latest(from: context.service)
  }

  // MARK: Log it

  public func save() async {
    if isNoted {
      return
    }
    guard let verdict = answer.verdict else {
      needsAVerdict = true
      asks += 1
      return
    }
    guard saving.begin() else { return }
    // Read once. A send that waits for a new log-in goes to whoever was shown
    // when Log it was pressed.
    let audience = audience
    do {
      try await context.drafts.sending {
        if isStale, try await catchUp() {
          throw SeenByFewer()
        }
        try await submit(sending(verdict, to: audience))
      }
    } catch is SeenByFewer {
      sayWhoSeesIt()
      return
    } catch is CancellationError {
      saving.finish()
      return
    } catch {
      await refuse(error)
      return
    }
    // Nothing after this can say it was not.
    isSaved = true
    mayBeSaved = false
    context.owed.forget(place)
    await onSaved()
    isNoted = true
    saving.finish()
    noted = await sentence()
  }

  /// Reads the kit again, and answers whether fewer can see it now than are
  /// shown. Then that is what is shown.
  private func catchUp() async throws -> Bool {
    kit = try await context.service.kit(kit.id)
    isStale = false
    guard audience.isWider(than: kit.answer.audience) else { return false }
    answer.audience = kit.answer.audience
    return true
  }

  private func submit(_ verdict: VerdictToSend) async throws {
    do {
      try await context.service.submitVerdict(verdict, on: kit.id)
    } catch {
      if mayHaveLanded(error) {
        mayBeSaved = true
        tried.formUnion([verdict.audience, kit.answer.audience])
      }
      throw error
    }
  }

  private func sayWhoSeesIt() {
    let failure = LogFailure(changedTo: audience)
    saving.fail(because: failure.cause, canRetry: failure.canRetry)
  }

  private func refuse(_ error: any Error) async {
    let code = problemCode(of: error)
    owe()
    // Said first, and then sent over what the server has now if the runner
    // asks for it.
    if code == .conflict {
      isStale = true
      if await (try? catchUp()) == true {
        sayWhoSeesIt()
        return
      }
    }
    if code == .emailUnconfirmed {
      beside.sharing.email = .unconfirmed
    }
    let failure = LogFailure(error)
    saving.fail(because: failure.cause, canRetry: failure.canRetry)
    await context.notice(error)
  }

  private func sending(_ verdict: Verdict, to audience: WritableAudience) -> VerdictToSend {
    VerdictToSend(
      verdict: verdict, audience: audience, tags: answer.tags,
      flags: kit.pieces.map { .init(pieceID: $0.id, flag: answer.flags[$0.id]) },
      effort: hasPickedEffort ? answer.effort : nil, revision: kit.revision
    )
  }

  private func sentence() async -> Forms? {
    guard let band else { return Forms(CopyKey.log(.notedNoWeather).text) }
    guard let first = kit.pieces.first else { return Forms(CopyKey.log(.notedNoKit).text) }
    let wear = try? await context.service.wear(of: first.id, in: band)
    return wear.map { $0.noted(first.name, in: band.forms(in: units.temperature)) }
  }
}

private struct SeenByFewer: Error {}

private extension Optional where Wrapped: Sendable {
  func asyncMap<Answer: Sendable>(
    _ read: @Sendable (Wrapped) async -> Answer?
  ) async -> Answer? {
    switch self {
    case let .some(value): await read(value)
    case .none: nil
    }
  }
}

extension Kit {
  /// The band it is judged in, which a verdict it already has may move.
  var band: Band? {
    conditions.map { run in answer.verdict.map(run.band(judged:)) ?? run.band }
  }
}
