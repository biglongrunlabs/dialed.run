/// One shared run in full: what the feed says of it, and what was worn.
public struct Entry: Equatable, Sendable {
  public let post: Post
  public let duration: RunDuration
  /// Whether it has a verdict, even one this build does not know.
  public let isJudged: Bool
  public let tags: [EntryTag]
  public let pieces: [WornPiece]

  public init(
    post: Post, duration: RunDuration, isJudged: Bool, tags: [EntryTag], pieces: [WornPiece]
  ) {
    self.post = post
    self.duration = duration
    self.isJudged = isJudged
    self.tags = tags
    self.pieces = pieces
  }
}

/// What a runner said of a whole kit. The raw value is the API's, and the order
/// is the website's.
public enum EntryTag: String, CaseIterable, Sendable {
  case coldFirstMile = "cold_first_mile"
  case coldThroughout = "cold_throughout"
  case overheatedLate = "overheated_late"
  case sleevesDamp = "sleeves_damp"
  case chafed
  case perfectWarmup = "perfect_warmup"
  case windCutThrough = "wind_cut_through"
  case handsCold = "hands_cold"
  case handsSweaty = "hands_sweaty"

  /// "cold first mile".
  public var label: String {
    rawValue.replacing("_", with: " ")
  }
}

/// A piece as it was worn on one run.
public struct WornPiece: Equatable, Identifiable, Sendable {
  /// What its runner said of it alone. One that was fine has nothing said.
  public enum Flag: String, CaseIterable, Sendable {
    case tooMuch = "too_much"
    case notEnough = "not_enough"
  }

  public let id: String
  /// Its brand and its name.
  public let name: String
  /// Nobody has said which one it is, so it has no brand.
  public let isGeneric: Bool
  /// "Jacket".
  public let kind: String?
  public let flag: Flag?
  /// Where it is sold, for a piece with a link.
  public let shop: ShopSite?

  public init(
    id: String, name: String, brand: String?, kind: String?, flag: Flag?, shop: ShopSite? = nil
  ) {
    self.id = id
    self.name = [brand, name].compactMap(\.self).joined(separator: " ")
    isGeneric = brand == nil
    self.kind = kind
    self.flag = flag
    self.shop = shop
  }
}
