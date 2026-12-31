import CoreGraphics
import Foundation
import UIKit

/// What a text's place on the screen is drawn with, read from a picture of it.
/// The rules that clear one of the audit's findings measure through here, so
/// it answers nothing where it can't be sure.
struct DrawnText {
  private struct Pixel: Hashable {
    let red: UInt8
    let green: UInt8
    let blue: UInt8

    var luminance: Double {
      zip([red, green, blue], [0.2126, 0.7152, 0.0722]).reduce(0) { sum, part in
        let value = Double(part.0) / 255
        return sum + part.1 * (value <= 0.04045 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4))
      }
    }

    func isLike(_ other: Pixel) -> Bool {
      zip([red, green, blue], [other.red, other.green, other.blue]).allSatisfy { abs(Int($0) - Int($1)) <= 6 }
    }

    /// Whether this is `ground` with some of `ink` over it, as the soft edge of
    /// a stroke is.
    func isBlend(of ground: Pixel, and ink: Pixel) -> Bool {
      let parts = { (pixel: Pixel) in [pixel.red, pixel.green, pixel.blue].map(Double.init) }
      let step = zip(parts(ink), parts(ground)).map { $0 - $1 }
      let away = zip(parts(self), parts(ground)).map { $0 - $1 }
      let length = step.reduce(0) { $0 + $1 * $1 }
      guard length > 0 else { return false }
      let share = zip(away, step).reduce(0) { $0 + $1.0 * $1.1 } / length
      return (-0.03 ... 1.03).contains(share)
        && zip(away, step).allSatisfy { abs($0 - share * $1) <= 6 }
    }
  }

  /// Under this it is the ground: glass lets what is behind it through at up to
  /// 1.04 to 1. Under the second it is a shade of the ground.
  private static let ground = 1.05
  private static let shade = 1.25
  private let pixels: [Pixel]
  private let width: Int
  private let height: Int
  private let scale: Double
  /// Each pixel's contrast with the colour most of the place is drawn in.
  private let contrasts: [Double]
  private let groundColor: Pixel

  /// `frame` is in points, on a picture `scale` pixels to the point. Nil where
  /// the frame is not wholly in the picture.
  init?(_ picture: CGImage, in frame: CGRect, scale: Double) {
    let place = CGRect(
      x: frame.minX * scale, y: frame.minY * scale, width: frame.width * scale, height: frame.height * scale
    ).integral
    let whole = CGRect(x: 0, y: 0, width: picture.width, height: picture.height)
    guard
      !frame.isEmpty, whole.contains(place), let part = picture.cropping(to: place),
      let read = Self.pixels(of: part)
    else { return nil }
    width = part.width
    height = part.height
    self.scale = scale
    pixels = read
    let counts = Dictionary(read.map { ($0, 1) }, uniquingKeysWith: +)
    guard let color = counts.max(by: { $0.value < $1.value })?.key else { return nil }
    groundColor = color
    let most = color.luminance
    let known = counts.keys.reduce(into: [Pixel: Double]()) { list, pixel in
      let other = pixel.luminance
      list[pixel] = (max(most, other) + 0.05) / (min(most, other) + 0.05)
    }
    contrasts = read.map { known[$0] ?? 1 }
  }

  /// The picture drawn again in the screen's ordinary colours, and read. Nil
  /// where the bytes are not in an order this knows.
  private static func pixels(of picture: CGImage) -> [Pixel]? {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    format.preferredRange = .standard
    let size = CGSize(width: picture.width, height: picture.height)
    let drawn = UIGraphicsImageRenderer(size: size, format: format).image { _ in
      UIImage(cgImage: picture).draw(in: CGRect(origin: .zero, size: size))
    }.cgImage
    guard
      let drawn, drawn.width == picture.width, drawn.height == picture.height,
      drawn.bitsPerComponent == 8, drawn.bitsPerPixel == 32,
      let bytes = (drawn.dataProvider?.data as Data?).map(Array.init),
      bytes.count >= (drawn.height - 1) * drawn.bytesPerRow + drawn.width * 4
    else { return nil }
    let isBlueFirst: Bool
    switch (drawn.byteOrderInfo, drawn.alphaInfo) {
    case (.order32Little, .noneSkipFirst), (.order32Little, .premultipliedFirst): isBlueFirst = true
    case (.orderDefault, .noneSkipLast), (.orderDefault, .premultipliedLast),
         (.order32Big, .noneSkipLast), (.order32Big, .premultipliedLast): isBlueFirst = false
    default: return nil
    }
    return (0 ..< drawn.height).flatMap { row in
      (0 ..< drawn.width).map { column in
        let place = row * drawn.bytesPerRow + column * 4
        let (first, last) = (bytes[place], bytes[place + 2])
        return Pixel(red: isBlueFirst ? last : first, green: bytes[place + 1], blue: isBlueFirst ? first : last)
      }
    }
  }

  /// The weakest contrast of any stroke of the text with the plain ground round
  /// it. Nil where the ground there is not plain, or where no text is found: a
  /// pale text, a pattern or a photo gives nil or its own low number, never a
  /// higher one. What runs in from the frame's edge, such as a button's rim, is
  /// not the text, and may not come within 2 points of it. A mark at the end of
  /// a row that is no bigger than an icon needs only an icon's 3 to 1.
  var contrast: Double? {
    let outside = runningIn()
    let solid = pixels.indices.filter { contrasts[$0] >= Self.ground && !outside.contains($0) && isSolid($0) }
    // A shade of the ground may be a text nobody can see.
    guard !solid.contains(where: { contrasts[$0] < Self.shade }) else { return nil }
    let end = trailingMark(Set(solid.map { $0 % width }).sorted())
    let text = solid.filter { $0 % width < end }
    let mark = solid.filter { $0 % width >= end }
    let isSure = text.count >= 40 && mark.allSatisfy { contrasts[$0] >= 3 }
    guard isSure, isPlain(around: text, outside: outside) else { return nil }
    return text.map { contrasts[$0] }.min()
  }

  /// How tall the first line's letters are, in points.
  var letterHeight: Double? {
    let outside = runningIn()
    let isInked = (0 ..< height).map { row in
      (row * width ..< (row + 1) * width).contains { contrasts[$0] >= 3 && !outside.contains($0) }
    }
    guard let first = isInked.firstIndex(of: true) else { return nil }
    let last = isInked[first...].firstIndex(of: false) ?? height
    return Double(last - first) / scale
  }

  /// Every pixel that is not ground and is joined to the frame's edge by others.
  private func runningIn() -> Set<Int> {
    let edge = pixels.indices.filter { place in
      let (row, column) = (place / width, place % width)
      return row == 0 || column == 0 || row == height - 1 || column == width - 1
    }
    var left = edge.filter { contrasts[$0] >= Self.ground }
    var found = Set(left)
    while let place = left.popLast() {
      for next in neighbours(of: place) where contrasts[next] >= Self.ground && found.insert(next).inserted {
        left.append(next)
      }
    }
    return found
  }

  private func neighbours(of place: Int) -> [Int] {
    let (row, column) = (place / width, place % width)
    return [
      row > 0 ? place - width : nil, row < height - 1 ? place + width : nil,
      column > 0 ? place - 1 : nil, column < width - 1 ? place + 1 : nil
    ].compactMap(\.self)
  }

  /// Inside a stroke or a fill, where nothing is blended with its neighbour.
  private func isSolid(_ place: Int) -> Bool {
    let near = neighbours(of: place)
    return near.count == 4 && near.allSatisfy { pixels[$0].isLike(pixels[place]) }
  }

  /// Whether the text's place, and 2 points round it, holds only the ground,
  /// the text and the soft edges of its strokes.
  private func isPlain(around text: [Int], outside: Set<Int>) -> Bool {
    let margin = Int(2 * scale)
    let (rows, columns) = (text.map { $0 / width }, text.map { $0 % width })
    guard
      let top = rows.min(), let bottom = rows.max(), let left = columns.min(), let right = columns.max()
    else { return false }
    let strokes = Set(text)
    let inked = inked(like: text)
    var stray = 0
    for row in max(top - margin, 0) ... min(bottom + margin, height - 1) {
      for column in max(left - margin, 0) ... min(right + margin, width - 1) {
        let place = row * width + column
        guard contrasts[place] >= Self.ground, !strokes.contains(place) else { continue }
        guard !outside.contains(place) else { return false }
        stray += isNear(place, strokes) || isThin(place, inked) ? 0 : 1
      }
    }
    return Double(stray) < Double(text.count) * 0.05
  }

  /// Within a point of one of them.
  private func isNear(_ place: Int, _ others: Set<Int>) -> Bool {
    let reach = Int(scale)
    let (row, column) = (place / width, place % width)
    return (max(row - reach, 0) ... min(row + reach, height - 1)).contains { near in
      (max(column - reach, 0) ... min(column + reach, width - 1)).contains { others.contains(near * width + $0) }
    }
  }

  /// Part of a stroke too thin to have a solid middle, as the bars of a small
  /// "TEE" are: the text's own colour, or its soft edge beside it.
  private func isThin(_ place: Int, _ inked: Set<Int>) -> Bool {
    guard let ink = inked.first.map({ pixels[$0] }) else { return false }
    return pixels[place].isBlend(of: groundColor, and: ink) && isNear(place, inked)
  }

  /// Every pixel in the text's colour. None where the text has more than one,
  /// so a pale word is never taken for the edge of a dark one.
  private func inked(like text: [Int]) -> Set<Int> {
    guard let ink = text.first.map({ pixels[$0] }), text.allSatisfy({ pixels[$0].isLike(ink) }) else { return [] }
    return Set(pixels.indices.filter { pixels[$0].isLike(ink) })
  }

  /// Where a mark no wider than 20 points starts, past a gap of 12 or more at
  /// the end of the row, or the row's end where there is none.
  private func trailingMark(_ columns: [Int]) -> Int {
    guard let last = columns.last else { return width }
    let gap = Array(zip(columns, columns.dropFirst())).last { Double($1 - $0) >= 12 * scale }
    guard let start = gap?.1, Double(last - start) <= 20 * scale else { return width }
    return start
  }
}
