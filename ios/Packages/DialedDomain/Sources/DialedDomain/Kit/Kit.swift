/// A kit of the runner's own on a run, as its verdict screen reads it.
public struct Kit: Equatable, Identifiable, Sendable {
  public let id: String
  public let day: RunDay
  public let distance: Distance
  public let conditions: RunConditions?
  public let pieces: [KitPiece]
  public let answer: KitAnswer
  /// What the runner's watch rated the run, out of 10, while the effort shown
  /// is still the watch's.
  public let watchRating: Int?
  /// The state this was read in, which a verdict sends back.
  public let revision: Int

  public init(
    id: String, day: RunDay, distance: Distance, conditions: RunConditions?, pieces: [KitPiece],
    answer: KitAnswer, watchRating: Int?, revision: Int
  ) {
    self.id = id
    self.day = day
    self.distance = distance
    self.conditions = conditions
    self.pieces = pieces
    self.answer = answer
    self.watchRating = watchRating
    self.revision = revision
  }
}

/// A piece of a kit.
public struct KitPiece: Equatable, Identifiable, Sendable {
  public let id: String
  public let name: String
  /// Whether it can be too much or not enough: a top, a bottom, an outer layer
  /// or something for the hands or head, never shoes or extras.
  public let setsWarmth: Bool

  public init(id: String, name: String, category: String, layer: String?) {
    self.id = id
    self.name = name
    setsWarmth = layer == "outer" || Self.warm.contains(category)
  }

  private static let warm: Set = ["top", "bottom", "headwear", "neckwear", "gloves"]
}

/// How a kit felt, as the runner says it.
public struct KitAnswer: Equatable, Sendable {
  public var verdict: Verdict?
  public var tags: Set<EntryTag>
  /// By the piece's id. A piece that was fine is not in it.
  public var flags: [String: PieceFlag]
  public var effort: Effort?
  public var audience: WritableAudience

  public init(
    verdict: Verdict? = nil, tags: Set<EntryTag> = [], flags: [String: PieceFlag] = [:],
    effort: Effort? = nil, audience: WritableAudience
  ) {
    self.verdict = verdict
    self.tags = tags
    self.flags = flags
    self.effort = effort
    self.audience = audience
  }
}

/// A kit as it is sent: all of it, and who sees it.
public struct KitToSend: Equatable, Sendable {
  public let pieceIDs: [String]
  public let audience: WritableAudience

  public init(pieceIDs: [String], audience: WritableAudience) {
    self.pieceIDs = pieceIDs
    self.audience = audience
  }
}

/// A verdict as it is sent.
public struct VerdictToSend: Equatable, Sendable {
  public let verdict: Verdict
  public let audience: WritableAudience
  public let tags: Set<EntryTag>
  /// Every piece of the kit, in its order, with its flag when it has one.
  public let flags: [Flagged]
  /// Only an effort the runner picked. The server has the watch's.
  public let effort: Effort?
  public let revision: Int

  public struct Flagged: Equatable, Sendable {
    public let pieceID: String
    public let flag: PieceFlag?

    public init(pieceID: String, flag: PieceFlag?) {
      self.pieceID = pieceID
      self.flag = flag
    }
  }

  public init(
    verdict: Verdict, audience: WritableAudience, tags: Set<EntryTag>, flags: [Flagged],
    effort: Effort?, revision: Int
  ) {
    self.verdict = verdict
    self.audience = audience
    self.tags = tags
    self.flags = flags
    self.effort = effort
    self.revision = revision
  }
}

/// What went wrong with one piece. The raw value is the API's.
public enum PieceFlag: String, CaseIterable, Sendable {
  case tooMuch = "too_much"
  case notEnough = "not_enough"
}
