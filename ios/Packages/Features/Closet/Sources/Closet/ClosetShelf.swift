public import DialedDomain

/// What of the closet is in view, and what the filters offer.
public struct ClosetShelf: Equatable, Sendable {
  /// One answer of a filter. `value` is nothing for "All".
  public struct Choice<Value: Equatable & Sendable>: Equatable, Sendable {
    public let value: Value?
    public let words: CopyKey
    public let count: Int
  }

  public let tiles: [ClosetTile]
  /// "47 pieces", or "14 · Tops" once a group is picked.
  public let title: Forms
  /// "Filtered: [40–55°] · Covered".
  public let filtered: Forms?
  public let stillGeneric: String?
  /// Whether it is the filters that leave nothing.
  public let isNoMatch: Bool
  public let groups: [Choice<String>]
  public let coverages: [Choice<PieceCoverage>]
  /// The degrees its pieces work at. Nothing where none says.
  public let span: ClosedRange<Int>?
  /// The degrees asked for, and in words once any are.
  public let degrees: ClosedRange<Int>?
  public let worksAt: Forms?
  /// "Retired (3)", where there are any.
  public let retired: Forms?

  /// The counts are of everything the retired switch lets in, so they say what
  /// the closet holds and not what one more filter would leave.
  init(_ pieces: [ClosetPiece], _ filter: ClosetFilter, _ sort: ClosetSort, in units: Units) {
    let admitted = pieces.filter(filter.admits)
    let found = admitted.filter(filter.matches)
    let shown = sort == .group ? ClosetOrder.sorted(found) : ClosetOrder.mostDialed(found)
    let badges = PieceBadge.badges(of: shown)
    tiles = shown.map { ClosetTile($0, badges[$0.id], in: units) }
    title = Self.title(shown.count, filter.group)
    filtered = filter.line(in: units.temperature)
    stillGeneric = Self.nudge(shown)
    isNoMatch = shown.isEmpty && filter.count > 0
    groups = Self.groups(of: admitted)
    coverages = Self.coverages(of: admitted)
    span = WorksAt.span(of: admitted.compactMap(\.worksAt), in: units.temperature)
    degrees = span.map { filter.degrees(of: $0, in: units.temperature) }
    worksAt = filter.worksAt?.forms(in: units.temperature)
    let old = pieces.count { $0.isRetired }
    retired = old == 0
      ? nil
      : Forms(
        shown: CopyKey.closet(.retiredCount).text(old), said: CopyKey.closet(.showRetired).text(old)
      )
  }

  private static func title(_ count: Int, _ group: String?) -> Forms {
    guard let words = group.flatMap({ CopyKey.closetGroup($0) }) else {
      return Forms(CopyKey.pieces(count))
    }
    return Forms(joining: [Forms("\(count)"), Forms(words.text)])
  }

  private static func nudge(_ shown: [ClosetPiece]) -> String? {
    let generic = shown.count { $0.isGeneric }
    return generic == 0
      ? nil
      : CopyKey.closet(.stillGeneric).text(shown.count)
      .replacing("{generic}", with: "\(generic)")
  }

  /// A group with nothing in it is not offered, nor one this build has no
  /// name for.
  private static func groups(of pieces: [ClosetPiece]) -> [Choice<String>] {
    let named: [Choice<String>] = ClosetOrder.groups.compactMap { group in
      let count = pieces.count { $0.group == group }
      return count == 0
        ? nil : CopyKey.closetGroup(group).map { Choice(value: group, words: $0, count: count) }
    }
    return [Choice(value: nil, words: .closet(.all), count: pieces.count)] + named
  }

  private static func coverages(of pieces: [ClosetPiece]) -> [Choice<PieceCoverage>] {
    let known = PieceCoverage.allCases.map { level in
      Choice(
        value: level, words: .closet(level.label), count: pieces.count { $0.coverage == level }
      )
    }
    return [Choice(value: nil, words: .closet(.all), count: pieces.count)] + known
  }
}
