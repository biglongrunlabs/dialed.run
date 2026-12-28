import CoreGraphics
import DialedDesignCore
import Foundation
import ImageIO
import Testing

struct SlotPictureTests {
  private let slot = PixelSize(width: 40, height: 50, scale: 1)

  @Test func `a slot's size is in whole pixels`() {
    let size = PixelSize(width: 100.2, height: 33.3, scale: 3)
    #expect(size.width == 301)
    #expect(size.height == 100)
  }

  /// Wider than the slot, taller than it by as much as is held whole, and its
  /// own shape.
  @Test(arguments: [(400, 200), (200, 500), (400, 500)])
  func `a large photo is cut to exactly the slot`(width: Int, height: Int) throws {
    let picture = try #require(try SlotPicture.filling(slot, from: photo(width, height)))
    #expect(picture.width == 40)
    #expect(picture.height == 50)
    #expect(picture.bitsPerPixel == 32)
  }

  @Test func `a wide photo loses its sides`() throws {
    // Red for a quarter, green for the middle half, blue for a quarter.
    let picture = try #require(try SlotPicture.filling(slot, from: photo(400, 200)))
    for place in [(2, 25), (20, 2), (20, 47), (37, 25)] {
      #expect(try colour(of: picture, at: place) == .green)
    }
  }

  @Test func `a photo of the slot's shape loses nothing`() throws {
    let picture = try #require(try SlotPicture.filling(slot, from: photo(400, 500)))
    #expect(try colour(of: picture, at: (3, 25)) == .red)
    #expect(try colour(of: picture, at: (20, 25)) == .green)
    #expect(try colour(of: picture, at: (36, 25)) == .blue)
  }

  @Test func `a photo kept on its side is shown the right way up`() throws {
    // Turned a quarter, 500 by 400 is 400 by 500, and its bands lie across.
    let picture = try #require(try SlotPicture.filling(slot, from: photo(500, 400, turn: 6)))
    #expect(picture.width == 40)
    #expect(picture.height == 50)
    #expect(try colour(of: picture, at: (20, 4)) == .red)
    #expect(try colour(of: picture, at: (20, 25)) == .green)
    #expect(try colour(of: picture, at: (20, 45)) == .blue)
  }

  @Test func `one that does not say how it was kept is the right way up`() throws {
    let picture = try #require(SlotPicture.filling(slot, from: bitmapFile(bands(400), 400, 200)))
    #expect(picture.width == 40)
    #expect(picture.height == 50)
  }

  @Test(arguments: [2, 3, 4])
  func `one that was only flipped keeps its shape`(turn: Int) throws {
    let picture = try #require(try SlotPicture.filling(slot, from: photo(400, 200, turn: turn)))
    #expect(picture.width == 40)
    #expect(try colour(of: picture, at: (2, 25)) == .green)
  }

  @Test func `one on its side is not taken for one that is not`() throws {
    // On its side at 200 by 400, it is wider than the slot once turned.
    let picture = try #require(try SlotPicture.filling(slot, from: photo(200, 400, turn: 5)))
    #expect(picture.width == 40)
    #expect(picture.height == 50)
  }

  @Test func `a photo smaller than its slot is not made larger`() throws {
    let picture = try #require(try SlotPicture.filling(slot, from: photo(20, 100)))
    #expect(picture.width == 20)
    #expect(picture.height == 25)
  }

  @Test func `one far longer than its slot is held at twice the slot's length`() throws {
    // To fill the slot it would be 500 long. At 100 it is 10 tall, for 8 by 10.
    let picture = try #require(try SlotPicture.filling(slot, from: photo(1000, 100)))
    #expect(picture.width == 8)
    #expect(picture.height == 10)
  }

  @Test func `a sliver still has a pixel each way`() throws {
    let wide = try #require(try SlotPicture.filling(slot, from: photo(100, 1)))
    #expect(wide.width == 1)
    #expect(wide.height == 1)
    let flat = PixelSize(width: 400, height: 4, scale: 1)
    let narrow = try #require(try SlotPicture.filling(flat, from: photo(1, 100)))
    #expect(narrow.height == 1)
  }

  @Test func `a wide colour photo keeps its colours`() throws {
    let bytes = try photo(400, 500, in: CGColorSpace.displayP3)
    let picture = try #require(SlotPicture.filling(slot, from: bytes))
    #expect(picture.colorSpace?.name == CGColorSpace.displayP3)
    #expect(picture.bitsPerComponent == 8)
  }

  @Test func `what is not a picture gives nothing`() {
    #expect(SlotPicture.filling(slot, from: Data("no".utf8)) == nil)
    #expect(SlotPicture.filling(slot, from: Data()) == nil)
  }

  @Test(arguments: [(0.0, 50.0), (40, 0)])
  func `a slot with no size gives nothing`(width: Double, height: Double) throws {
    let none = PixelSize(width: width, height: height, scale: 1)
    #expect(try SlotPicture.filling(none, from: photo(400, 500)) == nil)
  }
}

private enum Band {
  case red, green, blue, mixed
}

/// A row of three bands, red, green and blue, the middle one half the width.
private func bands(_ width: Int) -> [UInt8] {
  (0 ..< width).flatMap { place -> [UInt8] in
    switch Double(place) / Double(width) {
    case ..<0.25: [0, 0, 255, 255]
    case ..<0.75: [0, 255, 0, 255]
    default: [255, 0, 0, 255]
    }
  }
}

private func photo(
  _ width: Int, _ height: Int, turn: Int = 1, in name: CFString = CGColorSpace.sRGB
) throws -> Data {
  let bitmap = bitmapFile(bands(width), width, height)
  let source = try #require(CGImageSourceCreateWithData(bitmap as CFData, nil))
  let plain = try #require(CGImageSourceCreateImageAtIndex(source, 0, nil))
  let space = try #require(CGColorSpace(name: name))
  return try file(#require(plain.copy(colorSpace: space)), turn: turn)
}

/// The simplest picture file there is: a header, then each pixel, blue first.
private func bitmapFile(_ row: [UInt8], _ width: Int, _ height: Int) -> Data {
  func small(_ value: Int) -> [UInt8] {
    [UInt8(value & 255), UInt8(value >> 8 & 255)]
  }
  func large(_ value: Int) -> [UInt8] {
    small(value & 65535) + small(value >> 16)
  }
  let size = row.count * height
  let head = [66, 77] + large(54 + size) + large(0) + large(54)
  let facts = large(40) + large(width) + large(height) + small(1) + small(32)
  let rest = large(0) + large(size) + large(0) + large(0) + large(0) + large(0)
  return Data(head + facts + rest) + Data(repeatElement(row, count: height).joined())
}

private func file(_ image: CGImage, turn: Int) throws -> Data {
  let data = NSMutableData()
  let file = try #require(CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil))
  CGImageDestinationAddImage(file, image, [kCGImagePropertyOrientation: turn] as CFDictionary)
  try #require(CGImageDestinationFinalize(file))
  return data as Data
}

/// Which band a place in the picture is, counted from its top left.
private func colour(of image: CGImage, at place: (Int, Int)) throws -> Band {
  let bytes = try #require(image.dataProvider?.data) as Data
  let start = place.1 * image.bytesPerRow + place.0 * image.bitsPerPixel / 8
  // Each pixel is one byte unused, then red, green and blue.
  try #require(image.alphaInfo == .noneSkipFirst && image.byteOrderInfo == .orderDefault)
  switch (bytes[start + 1] > 150, bytes[start + 2] > 150, bytes[start + 3] > 150) {
  case (true, false, false): return .red
  case (false, true, false): return .green
  case (false, false, true): return .blue
  default: return .mixed
  }
}
