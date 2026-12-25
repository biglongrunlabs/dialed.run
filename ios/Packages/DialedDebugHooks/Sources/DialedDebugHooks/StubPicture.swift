#if DEBUG
  import Foundation

  /// A made-up picture, written as a portable pixmap: a line of text, then
  /// three bytes a pixel. Only the photo code may use an image encoder.
  enum StubPicture {
    private static let teal: [UInt8] = [48, 176, 199]
    private static let orange: [UInt8] = [255, 149, 0]

    /// Teal, with its first quarter in orange.
    nonisolated static func file(width: Int, height: Int) -> Data {
      let plain = Array(repeating: teal, count: width).flatMap(\.self)
      let half = Array(repeating: orange, count: width / 2).flatMap(\.self)
      let split = half + plain.dropFirst(half.count)
      let rows = (0 ..< height).flatMap { $0 < height / 2 ? split : plain }
      return Data("P6 \(width) \(height) 255\n".utf8) + Data(rows)
    }
  }
#endif
