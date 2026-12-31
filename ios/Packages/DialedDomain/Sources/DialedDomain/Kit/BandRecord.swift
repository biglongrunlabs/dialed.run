/// What the runner's other runs in a band say of a kit: how each piece did,
/// the tags they used, and how they called those runs.
public struct BandRecord: Equatable, Sendable {
  public struct Piece: Equatable, Sendable {
    public let runs: Int
    public let dialed: Int
    public let colder: Int
    public let warmer: Int

    public init(runs: Int, dialed: Int, colder: Int, warmer: Int) {
      self.runs = runs
      self.dialed = dialed
      self.colder = colder
      self.warmer = warmer
    }
  }

  /// By the piece's id. One not worn in the band is not in it.
  public let pieces: [String: Piece]
  public let tags: [EntryTag: Int]

  public init(pieces: [String: Piece], tags: [EntryTag: Int]) {
    self.pieces = pieces
    self.tags = tags
  }
}

/// How many of the runner's kits in a band wore a piece.
public struct BandWear: Equatable, Sendable {
  public let worn: Int
  public let total: Int

  public init(worn: Int, total: Int) {
    self.worn = worn
    self.total = total
  }
}
