public import DialedDomain
public import DialedMedia
import Foundation

/// One piece's page, in the words it is drawn and said in. A part with nothing
/// in it is left out.
public struct PiecePage: Equatable, Sendable {
  /// The shop's page, and what reading it found.
  public struct Shop: Equatable, Sendable {
    public let site: ShopSite
    /// "[SPECS FROM janji.com] · GREY VALUES ARE FROM THE PAGE". It is in the
    /// capitals it is drawn in, because the site keeps its own case.
    public let outcome: Forms?
  }

  public struct Range: Equatable, Sendable {
    public let words: CopyKey
    public let degrees: Forms
  }

  /// A part of the piece, and what it is made of.
  public struct LabelRow: Equatable, Identifiable, Sendable {
    /// Its place, which is the brand's order: two parts may share a name.
    public let id: Int
    public let part: String?
    public let materials: Forms
  }

  /// The brand's own label.
  public struct MadeOf: Equatable, Sendable {
    /// In the capitals it is drawn in, as `Shop.outcome` is.
    public let title: Forms
    public let rows: [LabelRow]
    public let credit: String?
  }

  /// A word for how it is made, and whether the shop's page lent it. A lent one
  /// is drawn grey, and said with where it is from.
  public struct Fact: Equatable, Sendable {
    public let words: Forms
    public let isLent: Bool
  }

  /// Something the website does to the piece.
  public struct Action: Equatable, Identifiable, Sendable {
    public let words: CopyKey
    public let page: PieceWebPage
    /// A menu that the system draws shows it as such (round 72, item 7i).
    public var isDestructive = false

    public var id: String {
      words.text
    }
  }

  public let name: String
  public let kind: Forms
  /// Said in brackets, after its kind.
  public let tags: [Forms]
  public let shop: Shop?
  /// The exact shade, as "#1f2a44".
  public let shade: String?
  public let color: Forms?
  public let photo: PhotoAddress?
  /// Other runners cannot see the photo yet.
  public let isChecking: Bool
  public let record: Forms
  public let range: Range?
  public let isUntested: Bool
  public let madeOf: MadeOf?
  public let facts: [Fact]
  /// The page that takes a correction, for a product other runners share.
  public let correction: PieceWebPage?
  public let actions: [Action]

  /// `zone` is the runner's, for the day it was retired.
  init(_ detail: PieceDetail, in units: Units, zone: TimeZone) {
    let piece = detail.piece
    name = piece.label
    kind = piece.kind(size: detail.size)
    tags = Self.tags(of: detail, zone: zone)
    shade = detail.color.hex
    color = Self.color(detail.color)
    photo = piece.photo.map { .piece(id: piece.id, size: .full, version: $0.version) }
    isChecking = piece.photo?.isChecking == true
    record = piece.line(in: units.distance)
    range = piece.worksAt.map { worksAt in
      Range(
        words: .piece(piece.isRetired ? .workedAt : .worksAt),
        degrees: worksAt.forms(in: units.temperature)
      )
    }
    isUntested = range == nil && (piece.record?.judged ?? 0) == 0
    madeOf = detail.composition.flatMap {
      MadeOf($0, brand: piece.brand, source: detail.shop.specSource)
    }
    facts = Self.facts(of: detail)
    let hasLent = facts.contains(where: \.isLent)
    shop = ShopSite(detail.shop.url).map { site in
      Shop(site: site, outcome: detail.shop.outcome?.line(hasLent: hasLent))
    }
    correction = detail.isProduct ? .piece(id: piece.id) : nil
    actions = Self.actions(of: piece)
  }

  private static func tags(of detail: PieceDetail, zone: TimeZone) -> [Forms] {
    let day = detail.retiredAt.map {
      RunDay(startedAt: $0, observedZone: nil, runnerZone: zone.identifier).monthDay
    }
    let retired = [CopyKey.piece(.retired).text, day].compactMap(\.self).joined(separator: " ")
    return [
      detail.piece.isGeneric ? Forms(CopyKey.closet(.generic).text) : nil,
      detail.piece.isRetired ? Forms(retired) : nil
    ].compactMap(\.self)
  }

  private static func color(_ color: PieceDetail.Color) -> Forms? {
    let words = [color.name, color.colorway].compactMap(\.self).filter { !$0.isEmpty }
    return words.isEmpty ? nil : Forms(joining: words.map { Forms($0) })
  }

  private static func facts(of detail: PieceDetail) -> [Fact] {
    let (stated, effective) = (detail.stated, detail.effective)
    let site = detail.shop.specSource ?? CopyKey.piece(.theMakersPage).text
    let from = CopyKey.piece(.from).text(site: site)
    func fact(_ words: String?, _ isLent: Bool) -> Fact? {
      words.map { words in
        Fact(words: Forms(shown: words, said: isLent ? "\(words), \(from)" : words), isLent: isLent)
      }
    }
    func holds(_ answer: Answer?, _ words: PieceCopy) -> String? {
      answer == .holds ? CopyKey.piece(words).text : nil
    }
    return [
      fact(effective.weight.flatMap(PieceCopy.weight), stated.weight == nil),
      fact(effective.fabric, stated.fabric == nil),
      fact(holds(effective.wind, .windResistant), stated.wind == nil),
      fact(holds(effective.water, .waterResistant), stated.water == nil),
      fact(detail.visibility.flatMap(PieceCopy.visibility), false)
    ].compactMap(\.self)
  }

  /// A retired piece is not edited: it is put back first.
  static func actions(of piece: ClosetPiece) -> [Action] {
    let page = PieceWebPage.piece(id: piece.id)
    let delete = Action(words: .piece(.delete), page: page, isDestructive: true)
    if piece.isRetired {
      return [Action(words: .piece(.unretire), page: page), delete]
    }
    return [
      Action(words: .piece(.edit), page: .edit(id: piece.id)),
      Action(words: .piece(.retire), page: page),
      delete
    ]
  }
}

private extension PiecePage.MadeOf {
  /// Named rows for more than one part, or else the label as it is written.
  /// With neither there is nothing to show.
  init?(_ composition: Composition, brand: String?, source: String?) {
    if composition.parts.count > 1 {
      rows = composition.parts.enumerated().map { place, part in
        PiecePage.LabelRow(
          id: place, part: part.name,
          materials: Forms(joining: part.materials.map { Forms($0.words) })
        )
      }
    } else if let verbatim = composition.verbatim {
      rows = [PiecePage.LabelRow(id: 0, part: nil, materials: Forms(verbatim))]
    } else {
      return nil
    }
    title = source.map { site in
      Forms(joining: [
        CopyKey.piece(.composition).capitals(), CopyKey.piece(.from).capitals(site: site)
      ])
    } ?? CopyKey.piece(.madeOf).capitals()
    credit = brand.map { CopyKey.piece(.labelledBy).text.replacing("{brand}", with: $0) }
  }
}
