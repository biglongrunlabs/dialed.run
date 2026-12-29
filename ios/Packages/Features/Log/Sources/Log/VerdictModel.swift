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
  private let onSaved: @MainActor () async -> Void

  init(
    kit: Kit, beside: Beside = Beside(), context: LogContext, onSaved: @escaping @MainActor () async -> Void
  ) {
    self.kit = kit
    self.beside = beside
    self.context = context
    self.onSaved = onSaved
    answer = kit.answer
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

  /// Whether closing would lose an answer.
  public var isChanged: Bool {
    !isSaved && answer != kit.answer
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
    } else {
      confirmEmail()
    }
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
    do {
      try await context.drafts.sending {
        if isStale {
          kit = try await context.service.kit(kit.id)
          isStale = false
        }
        try await context.service.submitVerdict(sending(verdict), on: kit.id)
      }
    } catch is CancellationError {
      saving.finish()
      return
    } catch {
      await refuse(error)
      return
    }
    // Nothing after this can say it was not.
    isSaved = true
    await onSaved()
    isNoted = true
    saving.finish()
    noted = await sentence()
  }

  private func refuse(_ error: any Error) async {
    let code = problemCode(of: error)
    // Said first, and then sent over what the server has now if the runner
    // asks for it.
    isStale = code == .conflict
    if code == .emailUnconfirmed {
      beside.sharing.email = .unconfirmed
    }
    let failure = LogFailure(error)
    saving.fail(because: failure.cause, canRetry: failure.canRetry)
    await context.notice(error)
  }

  private func sending(_ verdict: Verdict) -> VerdictToSend {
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
