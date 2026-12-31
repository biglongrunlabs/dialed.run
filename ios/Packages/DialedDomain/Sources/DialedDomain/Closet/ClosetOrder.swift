/// The order the closet is shown in: worn pieces, then retired ones, and in
/// each the groups in the website's order. Pieces of one group keep the order
/// they came in, and a group this build does not know is last.
public enum ClosetOrder {
  public static let groups = ["tops", "bottoms", "outer", "hands_head", "shoes", "socks_extras"]

  public static func sorted(_ pieces: [ClosetPiece]) -> [ClosetPiece] {
    let places = [false, true].flatMap { isRetired in
      (groups + [nil]).map { (isRetired, $0) }
    }
    return places.flatMap { isRetired, group in
      pieces.filter { piece in
        piece.isRetired == isRetired && known(piece.group) == group
      }
    }
  }

  /// The most dialed first, with retired ones still last. A piece judged on
  /// five runs is ahead of one judged on fewer, then the share dialed counts,
  /// then the runs judged. Equal pieces are in the order `sorted` gives.
  public static func mostDialed(_ pieces: [ClosetPiece]) -> [ClosetPiece] {
    sorted(pieces).enumerated().sorted { one, other in
      place(one.element, one.offset).lexicographicallyPrecedes(place(other.element, other.offset))
    }.map(\.element)
  }

  private static func place(_ piece: ClosetPiece, _ offset: Int) -> [Double] {
    let record = piece.record
    return [
      piece.isRetired ? 1 : 0, record?.isEnough == true ? 0 : 1, -(record?.share ?? 0),
      -Double(record?.judged ?? 0), Double(offset)
    ]
  }

  private static func known(_ group: String) -> String? {
    groups.first { $0 == group }
  }
}
