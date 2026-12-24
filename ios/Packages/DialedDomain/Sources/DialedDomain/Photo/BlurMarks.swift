/// Something on a photo to cover: a face the detector found, or a spot the
/// runner tapped.
public struct BlurMark: Hashable, Sendable {
  public enum Source: String, Sendable {
    case detected, tapped
  }

  public let region: PhotoRegion
  public let source: Source

  public init(_ region: PhotoRegion, _ source: Source) {
    self.region = region
    self.source = source
  }
}

/// The ninths of a photo, which a runner who does not point can cover.
public enum BlurCell: Int, CaseIterable, Sendable {
  case topLeft, top, topRight, left, middle, right, bottomLeft, bottom, bottomRight

  func region(in size: PhotoSize) -> PhotoRegion {
    let width = Double(size.width) / 3
    let height = Double(size.height) / 3
    return PhotoRegion(
      left: Double(rawValue % 3) * width, top: Double(rawValue / 3) * height, width: width, height: height
    )
  }
}

/// What is covered on one photo, in the order it was marked.
public struct BlurMarks: Hashable, Sendable {
  public let size: PhotoSize
  public private(set) var marks: [BlurMark]

  public init(on size: PhotoSize, _ marks: [BlurMark] = []) {
    self.size = size
    self.marks = marks
  }

  /// A tap covers about a head, whatever the photo's size.
  static let tapRatio = 0.1

  /// Covers a spot round the tap, or takes away the last spot of the runner's
  /// own that is under it. A tap on a face the detector found covers it again.
  public mutating func tap(left: Double, top: Double) {
    let isUnder = { (mark: BlurMark) in mark.source == .tapped && mark.region.contains(left: left, top: top) }
    if let last = marks.lastIndex(where: isUnder) {
      marks.remove(at: last)
      return
    }
    let side = Double(min(size.width, size.height)) * Self.tapRatio
    marks.append(
      BlurMark(PhotoRegion(left: left - side / 2, top: top - side / 2, width: side, height: side), .tapped)
    )
  }

  /// Covers the cell, or uncovers it.
  public mutating func toggle(_ cell: BlurCell) {
    let mark = BlurMark(cell.region(in: size), .tapped)
    if let covered = marks.firstIndex(of: mark) {
      marks.remove(at: covered)
    } else {
      marks.append(mark)
    }
  }

  public func isCovered(_ cell: BlurCell) -> Bool {
    marks.contains(BlurMark(cell.region(in: size), .tapped))
  }

  /// What to draw over the photo, in order.
  public var blocks: [BlurBlocks] {
    marks.compactMap { BlurBlocks($0, on: size) }
  }
}
