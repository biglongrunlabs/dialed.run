import UIKit

/// The lines of words drawn in a part of a picture, and whether one of them was
/// cut off with an ellipsis. Apple's audit doesn't notice that in a button that
/// has a name of its own: it reads the name, which is whole. Letters sliced off
/// with no ellipsis are not seen here either.
struct DrawnLines {
  /// From the top. True where the line ends in an ellipsis.
  let areCut: [Bool]

  /// `frame` holds the words and one plain ground, in points.
  init?(_ image: UIImage, in frame: CGRect) {
    guard let shades = Self.shades(of: image, in: frame), let ink = Self.ink(of: shades) else { return nil }
    // A gap of a pixel or two is inside a letter.
    areCut = Self.runs(ink.map { $0.contains(true) }, over: 2).map { Self.isCut(Array(ink[$0])) }
  }

  /// The rows of that part, each pixel as how light it is, of 765.
  private static func shades(of image: UIImage, in frame: CGRect) -> [[Int]]? {
    let format = UIGraphicsImageRendererFormat()
    format.scale = image.scale
    format.opaque = true
    format.preferredRange = .standard
    let part = UIGraphicsImageRenderer(size: frame.size, format: format).image { _ in
      image.draw(at: CGPoint(x: -frame.minX, y: -frame.minY))
    }.cgImage
    // The one byte in four that is not a colour is last in both orders.
    guard
      let part, part.bitsPerPixel == 32, part.bitsPerComponent == 8,
      part.byteOrderInfo == .order32Little || [.noneSkipLast, .premultipliedLast].contains(part.alphaInfo),
      let bytes = (part.dataProvider?.data as Data?).map(Array.init),
      bytes.count >= (part.height - 1) * part.bytesPerRow + part.width * 4
    else { return nil }
    return (0 ..< part.height).map { row in
      (0 ..< part.width).map { column in
        let place = row * part.bytesPerRow + column * 4
        return Int(bytes[place]) + Int(bytes[place + 1]) + Int(bytes[place + 2])
      }
    }
  }

  /// What is more like the darkest or lightest thing drawn than like the ground.
  private static func ink(of shades: [[Int]]) -> [[Bool]]? {
    let counts = Dictionary(grouping: shades.joined()) { $0 }.mapValues(\.count)
    guard let ground = counts.max(by: { $0.value < $1.value })?.key else { return nil }
    let apart = shades.map { row in row.map { abs($0 - ground) } }
    guard let most = apart.joined().max(), most > 120 else { return nil }
    return apart.map { row in row.map { $0 * 2 > most } }
  }

  /// Whether the last three things on the line are dots.
  private static func isCut(_ line: [[Bool]]) -> Bool {
    let columns = line[0].indices.map { column in line.contains { $0[column] } }
    let marks = runs(columns, over: 0)
    guard marks.count > 3 else { return false }
    return marks.suffix(3).allSatisfy { mark in
      let inked = line.indices.filter { line[$0][mark].contains(true) }
      return (inked.count * 3) < line.count
    }
  }

  /// The stretches that are true, joined where no more than `gap` is between.
  private static func runs(_ flags: [Bool], over gap: Int) -> [Range<Int>] {
    flags.indices.filter { flags[$0] }.reduce(into: []) { runs, place in
      if let last = runs.last, place - last.upperBound <= gap {
        runs[runs.count - 1] = last.lowerBound ..< place + 1
      } else {
        runs.append(place ..< place + 1)
      }
    }
  }
}
