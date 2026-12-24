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

  /// What it covers: a face grown to the head, a runner's own spot as they put
  /// it, and only the part that is on the photo.
  func covered(on size: PhotoSize) -> PhotoRegion? {
    let whole = source == .detected ? region.padded() : region
    return whole.clamped(to: size)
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

  /// Takes away the blur under the tap, the detector's too: the smallest, and
  /// the last of two the same size. On a bare spot, it covers one.
  public mutating func tap(left: Double, top: Double) {
    var hit: (index: Int, area: Double)?
    for (index, mark) in marks.enumerated() {
      guard let shape = mark.covered(on: size), shape.contains(left: left, top: top) else { continue }
      let area = shape.width * shape.height
      if area <= hit?.area ?? .infinity {
        hit = (index, area)
      }
    }
    if let hit {
      marks.remove(at: hit.index)
      return
    }
    let side = Double(min(size.width, size.height)) * Self.tapRatio
    marks.append(
      BlurMark(PhotoRegion(left: left - side / 2, top: top - side / 2, width: side, height: side), .tapped)
    )
  }

  /// Uncovers what the cell holds, faces included, or covers the whole cell
  /// when it holds nothing.
  public mutating func toggle(_ cell: BlurCell) {
    if isCovered(cell) {
      marks = marks.filter { !isHeld($0, in: cell) }
    } else {
      marks.append(BlurMark(cell.region(in: size), .tapped))
    }
  }

  public func isCovered(_ cell: BlurCell) -> Bool {
    marks.contains { isHeld($0, in: cell) }
  }

  /// A cell holds the runner's own blur of exactly the cell, and each face
  /// whose covered part has its middle there. So each face is in one cell, and
  /// a runner who does not point can reach every one.
  private func isHeld(_ mark: BlurMark, in cell: BlurCell) -> Bool {
    guard mark.source == .detected else { return mark.region == cell.region(in: size) }
    guard let shape = mark.covered(on: size) else { return false }
    let column = Int((shape.left + shape.width / 2) * 3 / Double(size.width))
    let row = Int((shape.top + shape.height / 2) * 3 / Double(size.height))
    return row * 3 + column == cell.rawValue
  }

  /// What to draw over the photo, in order.
  public var blocks: [BlurBlocks] {
    marks.compactMap { BlurBlocks($0, on: size) }
  }
}
