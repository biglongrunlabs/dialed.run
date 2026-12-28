#if DEBUG
  import DialedTestSupport
  import Foundation

  /// A made-up picture. Only the photo code may use an image encoder.
  enum StubPicture {
    private static let teal: [UInt8] = [48, 176, 199]
    private static let orange: [UInt8] = [255, 149, 0]

    /// Teal, with its first quarter in orange.
    nonisolated static func file(width: Int, height: Int) -> Data {
      let plain = Array(repeating: teal, count: width)
      let split = Array(repeating: orange, count: width / 2) + plain.dropFirst(width / 2)
      return Bitmap.file((0 ..< height).map { $0 < height / 2 ? split : plain })
    }
  }
#endif
