@testable import DialedPlatform
import Foundation
import Testing

struct JPEGFileTests {
  private static let start: [UInt8] = [0xFF, 0xD8]
  private static let scan: [UInt8] = [0xFF, 0xDA, 0, 2, 7, 0xFF, 0xE1, 9, 0xFF, 0xD9]

  /// A segment of `length` bytes after its marker, its own length among them.
  private static func segment(_ marker: UInt8, length: Int = 4) -> [UInt8] {
    [0xFF, marker, UInt8(length / 256), UInt8(length % 256)] + [UInt8](repeating: 5, count: length - 2)
  }

  private func cleaned(_ bytes: [UInt8]) throws -> [UInt8] {
    try [UInt8](JPEGFile.withoutMetadata(Data(bytes)))
  }

  @Test func `what says where, when or with what is taken out`() throws {
    let markers = Array(UInt8(0xE1) ... 0xED) + [0xEF, 0xFE]
    let notes = markers.flatMap { Self.segment($0, length: 300) }
    let table = Self.segment(0xDB, length: 67)
    #expect(try cleaned(Self.start + notes + table + notes + Self.scan) == Self.start + table + Self.scan)
  }

  @Test func `what the picture needs is kept, in order`() throws {
    let needed = [0xE0, 0xEE, 0xDB, 0xC0, 0xC1, 0xC2, 0xC4, 0xDD].flatMap { Self.segment($0) }
    #expect(try cleaned(Self.start + needed + Self.scan) == Self.start + needed + Self.scan)
  }

  @Test func `what comes after the picture's end is left out`() throws {
    let after = Self.start + Self.segment(0xE1) + Self.scan
    #expect(try cleaned(Self.start + Self.scan + after) == Self.start + Self.scan)
  }

  @Test func `a scan with nothing after its marker is still a scan`() throws {
    #expect(try cleaned(Self.start + [0xFF, 0xDA, 0, 2]) == Self.start + [0xFF, 0xDA, 0, 2])
  }

  @Test(arguments: [
    [],
    [0xFF],
    [0x89, 0x50, 0x4E, 0x47, 0xFF, 0xDA, 0, 2],
    // It ends before a scan.
    [0xFF, 0xD8],
    [0xFF, 0xD8, 0xFF, 0xDA, 0],
    [0xFF, 0xD8] + segment(0xE0),
    // A segment that says it is longer than the file.
    [0xFF, 0xD8, 0xFF, 0xE1, 0, 200, 1, 2, 3],
    // No marker where one has to be.
    [0xFF, 0xD8, 0x00, 0xDA, 0, 2, 7]
  ] as [[UInt8]])
  func `bytes that cannot be followed are refused`(bytes: [UInt8]) {
    #expect(throws: PhotoFailure.unreadable) { try cleaned(bytes) }
  }
}
