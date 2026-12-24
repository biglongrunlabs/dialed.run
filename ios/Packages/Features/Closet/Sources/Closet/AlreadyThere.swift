public import DialedDomain
public import DialedMedia
import Foundation

/// The pieces of the closet most like one being added (round 28, item 13), so
/// that nobody adds a piece twice.
public struct AlreadyThere: Equatable, Sendable {
  public struct Row: Equatable, Identifiable, Sendable {
    public let id: String
    public let name: String
    public let photo: PhotoAddress?
    /// "9 runs · 8/9 dialed 38–46°".
    public let record: Forms
    /// "Same name", "Retired".
    public let flags: [Forms]
  }

  /// "Already in your closet · Tops".
  public let title: Forms
  public let rows: [Row]
  /// "No tops yet.", where there are none.
  public let empty: Forms?

  /// How many are listed.
  static let most = 5

  /// `pieces` are the whole closet, in the order they were added, as the
  /// server lists them.
  init(_ pieces: [ClosetPiece], like draft: GarmentDraft, in units: Units) {
    let group = draft.category.group(draft.layer)
    let found = pieces.filter { $0.group == group }.enumerated().sorted { one, other in
      Self.place(one.element, one.offset, draft.type)
        .lexicographicallyPrecedes(Self.place(other.element, other.offset, draft.type))
    }
    let name: CopyKey? = .closetGroup(group)
    title = Forms(joining: [.addPiece(.already), name].compactMap { $0.map { Forms($0.text) } })
    rows = found.prefix(Self.most).map { Self.row($0.element, draft, units) }
    empty = rows.isEmpty
      ? CopyKey.noneYet(of: draft.type, in: draft.category)
      : nil
  }

  /// Of the picked type first, then in use, then most worn, then the newest.
  private static func place(_ piece: ClosetPiece, _ offset: Int, _ type: String?) -> [Int] {
    [
      type != nil && piece.type == type ? 0 : 1, piece.isRetired ? 1 : 0,
      -(piece.record?.runs ?? 0), -offset
    ]
  }

  private static func row(_ piece: ClosetPiece, _ draft: GarmentDraft, _ units: Units) -> Row {
    let isSame = same(piece.name, draft.name) && same(piece.brand ?? "", draft.brand)
    return Row(
      id: piece.id, name: piece.label,
      photo: piece.photo.map { .piece(id: piece.id, size: .thumb, version: $0.version) },
      record: record(piece, units),
      flags: [
        isSame && !folded(draft.name).isEmpty ? AddPieceCopy.sameName.rawValue : nil,
        piece.isRetired ? PieceCopy.retired.rawValue : nil
      ].compactMap(\.self).map { Forms($0) }
    )
  }

  private static func record(_ piece: ClosetPiece, _ units: Units) -> Forms {
    let runs = Forms(CopyKey.runs(piece.record?.runs ?? 0))
    guard let judged = piece.record?.judged, judged > 0 else {
      return Forms(joining: [runs, Forms(CopyKey.closet(.noVerdict).text)])
    }
    let line = Forms(joining: [runs, piece.dialed])
    guard let range = piece.worksAt?.forms(in: units.temperature) else { return line }
    return Forms(shown: "\(line.shown) \(range.shown)", said: "\(line.said) \(range.said)")
  }

  private static func same(_ one: String, _ other: String) -> Bool {
    folded(one) == folded(other)
  }

  /// A name as it is compared: its letters and digits, whatever their case or
  /// marks.
  private static func folded(_ name: String) -> [Substring] {
    name.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil)
      .split { !$0.isLetter && !$0.isNumber }
  }
}
