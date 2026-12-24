public import Foundation

/// One piece in full, as its own page shows it. A word the contract leaves
/// open is kept as it was sent, and one this build has no words for is left
/// out of the page.
public struct PieceDetail: Equatable, Sendable {
  /// What the piece is made like: what the runner said, or what holds for it
  /// once its product has filled what they left empty.
  public struct Facts: Equatable, Sendable {
    public let weight: String?
    public let fabric: String?
    public let wind: Answer?
    public let water: Answer?

    public init(
      weight: String? = nil, fabric: String? = nil, wind: Answer? = nil,
      water: Answer? = nil
    ) {
      self.weight = weight
      self.fabric = fabric
      self.wind = wind
      self.water = water
    }
  }

  public struct Color: Equatable, Sendable {
    /// One of the thirteen, such as "navy".
    public let name: String?
    /// The brand's own word for it, as the runner typed it.
    public let colorway: String?
    /// The exact shade, as "#1f2a44".
    public let hex: String?

    public init(name: String? = nil, colorway: String? = nil, hex: String? = nil) {
      self.name = name
      self.colorway = colorway
      self.hex = hex
    }
  }

  /// The shop's page, and what reading it found.
  public struct Shop: Equatable, Sendable {
    public let url: String?
    public let outcome: LinkOutcome?
    /// The site what it is made of was read from.
    public let specSource: String?

    public init(url: String? = nil, outcome: LinkOutcome? = nil, specSource: String? = nil) {
      self.url = url
      self.outcome = outcome
      self.specSource = specSource
    }
  }

  public let piece: ClosetPiece
  public let retiredAt: Date?
  public let size: String?
  public let color: Color
  public let visibility: String?
  public let stated: Facts
  public let effective: Facts
  /// The brand's own label, where its product has one.
  public let composition: Composition?
  /// It is a product other runners share, so its facts can be corrected.
  public let isProduct: Bool
  public let shop: Shop

  public init(
    piece: ClosetPiece, retiredAt: Date?, size: String?, color: Color, visibility: String?,
    stated: Facts, effective: Facts, composition: Composition?, isProduct: Bool, shop: Shop
  ) {
    self.piece = piece
    self.retiredAt = retiredAt
    self.size = size
    self.color = color
    self.visibility = visibility
    self.stated = stated
    self.effective = effective
    self.composition = composition
    self.isProduct = isProduct
    self.shop = shop
  }

  /// What the closet's list knows of a piece, before the rest has come.
  public init(knowing piece: ClosetPiece) {
    self.init(
      piece: piece, retiredAt: nil, size: nil, color: Color(), visibility: nil, stated: Facts(),
      effective: Facts(), composition: nil, isProduct: false, shop: Shop()
    )
  }
}

/// What came of reading a piece's link.
public enum LinkOutcome: Equatable, Sendable {
  /// `source` is the site. It is missing where the site may not be named.
  case found(source: String?)
  case nothing(source: String?)
  case unread(source: String?, isRetrying: Bool)
  case mismatch
  case reading
  /// It has no brand and model to read the page with.
  case noIdentity
  /// The runner's address is not confirmed.
  case unconfirmed
  case noProduct
}

/// What a piece is made of, in the brand's own words. Nothing is corrected,
/// put in order or added up.
public struct Composition: Equatable, Sendable {
  public struct Material: Equatable, Sendable {
    public let name: String
    public let percent: Double?

    public init(name: String, percent: Double?) {
      self.name = name
      self.percent = percent
    }

    /// "87% polyester", or the material alone where the label has no share.
    public var words: String {
      guard let percent else { return name }
      let whole = Int(percent)
      return "\(Double(whole) == percent ? "\(whole)" : "\(percent)")% \(name)"
    }
  }

  public struct Part: Equatable, Sendable {
    /// Such as "Body". One part alone often has no name.
    public let name: String?
    public let materials: [Material]

    public init(name: String?, materials: [Material]) {
      self.name = name
      self.materials = materials
    }
  }

  /// The label as it is written.
  public let verbatim: String?
  public let parts: [Part]

  public init(verbatim: String?, parts: [Part]) {
    self.verbatim = verbatim
    self.parts = parts
  }
}

/// What was said of something that is either so or not. One that was not
/// answered is no `Answer` at all.
public enum Answer: Equatable, Sendable {
  case holds
  case lacks

  public init(_ holds: Bool) {
    self = holds ? .holds : .lacks
  }
}
