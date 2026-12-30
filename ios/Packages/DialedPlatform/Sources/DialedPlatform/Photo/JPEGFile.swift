import Foundation

/// Takes out of a JPEG everything that is not the picture. An encoder that is
/// given bare pixels still writes a small Exif block, and a later version of
/// it could write more.
enum JPEGFile {
  /// The segments a picture needs: its tables, its frame, JFIF's header and
  /// Adobe's colour flag. Every other one goes, Exif, XMP, maker notes and
  /// comments among them.
  private static let kept: Set<UInt8> = [
    0xC0, 0xC1, 0xC2, 0xC4, 0xDB, 0xDD, 0xE0, 0xEE
  ]
  private static let startOfScan: UInt8 = 0xDA
  private static let endOfImage: UInt8 = 0xD9

  /// Throws `PhotoFailure.unreadable` for bytes that are not a JPEG, so a file
  /// this cannot follow is never passed on.
  static func withoutMetadata(_ jpeg: Data) throws -> Data {
    let bytes = [UInt8](jpeg)
    guard bytes.starts(with: [0xFF, 0xD8]) else { throw PhotoFailure.unreadable }
    var picture = Data(bytes.prefix(2))
    var start = 2
    while start + 3 < bytes.count, bytes[start] == 0xFF {
      let marker = bytes[start + 1]
      if marker == startOfScan {
        // What an encoder writes after the picture's end is not the picture. A
        // scan never holds the end's two bytes itself.
        let end = (start ..< bytes.count - 1).first { bytes[$0] == 0xFF && bytes[$0 + 1] == endOfImage }
        return picture + bytes[start ..< (end.map { $0 + 2 } ?? bytes.count)]
      }
      let end = start + 2 + Int(bytes[start + 2]) * 256 + Int(bytes[start + 3])
      guard end <= bytes.count else { break }
      if kept.contains(marker) {
        picture.append(contentsOf: bytes[start ..< end])
      }
      start = end
    }
    throw PhotoFailure.unreadable
  }
}
