/// Where to look for faces on a photo, and what the looks came to.
///
/// A detector shrinks what it is given, so on a whole photo it misses a face
/// that is not close up. The photo is looked at whole and then in tiles, which
/// finds nearly twice as many (design 423).
public enum FaceLook {
  static let tile = 512
  /// A quarter of each tile is the next one's too, so that a face on an edge is
  /// whole in one of them.
  static let step = 384

  /// The whole photo first, then its tiles, row by row. A photo no larger than
  /// a tile is looked at once.
  public static func parts(of size: PhotoSize) -> [PhotoRegion] {
    let whole = PhotoRegion(left: 0, top: 0, width: Double(size.width), height: Double(size.height))
    guard max(size.width, size.height) > tile else { return [whole] }
    return [whole] + starts(size.height).flatMap { top in
      starts(size.width).map { left in
        PhotoRegion(
          left: Double(left), top: Double(top),
          width: Double(min(tile, size.width)), height: Double(min(tile, size.height))
        )
      }
    }
  }

  /// Where the tiles begin along a side. The last one ends where it does.
  private static func starts(_ side: Int) -> [Int] {
    let last = max(0, side - tile)
    return Array(stride(from: 0, to: last, by: step)) + [last]
  }

  /// Each face once, though several looks found it. Boxes that share more than
  /// half of the smaller one are joined into the box round both, so joining
  /// never leaves uncovered what a look found.
  public static func faces(_ boxes: [PhotoRegion]) -> [PhotoRegion] {
    boxes.reduce(into: []) { faces, box in
      var joined = box
      while let same = faces.firstIndex(where: { $0.isMostlySharedWith(joined) }) {
        joined = joined.joined(with: faces.remove(at: same))
      }
      faces.append(joined)
    }
  }
}

public extension PhotoRegion {
  /// A box found on `part`, placed on the photo.
  func moved(from part: PhotoRegion) -> PhotoRegion {
    PhotoRegion(left: left + part.left, top: top + part.top, width: width, height: height)
  }
}

extension PhotoRegion {
  func isMostlySharedWith(_ other: PhotoRegion) -> Bool {
    let across = min(left + width, other.left + other.width) - max(left, other.left)
    let down = min(top + height, other.top + other.height) - max(top, other.top)
    let smaller = min(width * height, other.width * other.height)
    return across > 0 && down > 0 && across * down > smaller / 2
  }

  func joined(with other: PhotoRegion) -> PhotoRegion {
    let nearX = min(left, other.left)
    let nearY = min(top, other.top)
    return PhotoRegion(
      left: nearX, top: nearY,
      width: max(left + width, other.left + other.width) - nearX,
      height: max(top + height, other.top + other.height) - nearY
    )
  }
}
