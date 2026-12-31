public import Foundation

/// A made-up picture as a BMP, which every Apple platform reads and which needs
/// no encoder: a header, then the pixels as they are.
public enum Bitmap {
  /// `rows` run from the top, each pixel red, green and blue.
  public static func file(_ rows: [[[UInt8]]]) -> Data {
    let width = rows.first?.count ?? 0
    // Each row is filled up to a multiple of four bytes.
    let filling = [UInt8](repeating: 0, count: (4 - width * 3 % 4) % 4)
    let pixels = Data(rows.flatMap { $0.flatMap { $0.reversed() } + filling })
    let head = 54
    // The size of the file and where its pixels begin; then the size of the
    // second header, and the picture's. A height below zero runs from the top.
    let numbers = [head + pixels.count, 0, head, 40, width, -rows.count].flatMap(bytes)
    let format: [UInt8] = [1, 0, 24, 0] + [UInt8](repeating: 0, count: 24)
    return Data("BM".utf8) + numbers + format + pixels
  }

  /// Four bytes, the lowest first.
  private static func bytes(of number: Int) -> [UInt8] {
    let bits = UInt32(bitPattern: Int32(number))
    return [0, 8, 16, 24].map { UInt8(truncatingIfNeeded: bits >> $0) }
  }
}
