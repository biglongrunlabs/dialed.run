/// What a runner can put on a run: the closet, by group, against the run's
/// conditions.
public struct KitOptions: Equatable, Sendable {
  public let distance: Distance
  public let conditions: RunConditions?
  /// Its weather is on its way, and the suggestion with it.
  public let isWeatherPending: Bool
  /// The kit the run already has. An attach never replaces one.
  public let kitID: String?
  /// Who sees the kit the run has, or else who would see a new one.
  public let audience: WritableAudience
  public let groups: [KitGroup]

  public init(
    distance: Distance, conditions: RunConditions?, isWeatherPending: Bool, kitID: String?,
    audience: WritableAudience, groups: [KitGroup]
  ) {
    self.distance = distance
    self.conditions = conditions
    self.isWeatherPending = isWeatherPending
    self.kitID = kitID
    self.audience = audience
    self.groups = groups
  }
}

/// One group of the closet, in the server's order: the pieces that match
/// first.
public struct KitGroup: Equatable, Sendable {
  /// The API's word: `tops`, `hands_head`.
  public let name: String
  public let pieces: [KitOption]

  public init(name: String, pieces: [KitOption]) {
    self.name = name
    self.pieces = pieces
  }
}

/// A piece the picker offers.
public struct KitOption: Equatable, Identifiable, Sendable {
  public let id: String
  /// Its brand, when it has one, then its name.
  public let label: String
  /// The kind of piece it is, drawn where there is no photo.
  public let kind: String
  /// Whether it suits the run's conditions. One that nobody has said where it
  /// works does.
  public let isMatch: Bool
  public let photo: Photo?

  public struct Photo: Equatable, Sendable {
    public let version: String?

    public init(version: String?) {
      self.version = version
    }
  }

  public init(
    id: String, name: String, brand: String?, kind: String, isMatch: Bool, photo: Photo?
  ) {
    self.id = id
    label = [brand, name].compactMap(\.self).joined(separator: " ")
    self.kind = kind
    self.isMatch = isMatch
    self.photo = photo
  }
}

/// The runner's own kit worn nearest a run's conditions. It can name a piece
/// they have retired since, which no picker lists and an attach refuses.
public struct SuggestedKit: Equatable, Sendable {
  public let pieceIDs: [String]
  /// The day that kit's run was run.
  public let day: RunDay
  public let conditions: RunConditions

  public init(pieceIDs: [String], day: RunDay, conditions: RunConditions) {
    self.pieceIDs = pieceIDs
    self.day = day
    self.conditions = conditions
  }
}
