import CoreGraphics
import CoreTransferable
import DialedAdapters
import DialedDomain
import DialedPlatform
import Foundation
import ImageIO
import Testing
import UIKit
import UniformTypeIdentifiers

/// The photo pipeline with Apple's own decoder, detector and encoder. Every
/// picture is drawn here: none is of a person.
struct PhotoPipelineTests {
  private static let tools = PhotoTools(
    decoder: ImageIODecoder(), detector: VisionFaceDetector(), renderer: BlockRenderer()
  )

  private func open(_ file: Data) async throws -> PhotoDraft {
    let original = try await OriginalPhoto(importing: file, contentType: .image)
    return try await PhotoDraft.open(original, isBlurOn: true, with: Self.tools)
  }

  @Test(arguments: [UTType.heic, .jpeg, .png])
  func `a very large photo comes out small, upright and saying nothing`(type: UTType) async throws {
    let file = try Picture.file(Picture.card(width: 8000, height: 6000), as: type)
    let before = try Picture.properties(of: file)
    #expect(before[kCGImagePropertyGPSDictionary] != nil)

    let sent = try await open(file).finished()
    #expect(sent.jpeg.count <= PhotoLimits.maxBytes)
    let after = try Picture.properties(of: sent.jpeg)
    for kind in [
      kCGImagePropertyGPSDictionary, kCGImagePropertyExifDictionary, kCGImagePropertyTIFFDictionary,
      kCGImagePropertyIPTCDictionary, kCGImagePropertyOrientation
    ] {
      #expect(after[kind] == nil)
    }
    // The file says it was taken on its side, turned a quarter to the right.
    let pixels = try Pixels(sent.jpeg)
    #expect(pixels.width == 1536)
    #expect(pixels.height == PhotoLimits.longEdge)
    // The card is red, green, blue and grey from its top left; turned, blue
    // comes to the top left and red to the top right.
    #expect(pixels.main(100, 100) == .blue)
    #expect(pixels.main(1400, 100) == .red)
    #expect(pixels.main(1400, 1900) == .green)
  }

  @Test func `a covered spot is blocks, where it was tapped and nowhere else`() async throws {
    let file = try Picture.file(Picture.stripes(width: 1000, height: 600), as: .png, turned: false)
    var draft = try await open(file)
    #expect(try await Pixels(draft.finished().jpeg).contrast(200, 100) > 150)

    // The spot is 60 across: a tenth of the short side.
    draft.marks.tap(left: 200, top: 100)
    let pixels = try await Pixels(draft.finished().jpeg)
    #expect(pixels.contrast(200, 100) < 40)
    #expect(pixels.contrast(200, 500) > 150)
    #expect(pixels.contrast(800, 100) > 150)

    draft.isBlurOn = false
    #expect(try await Pixels(draft.finished().jpeg).contrast(200, 100) > 150)
  }

  @Test func `every part is looked at, and no one is found in stripes`() async throws {
    let file = try Picture.file(Picture.stripes(width: 1000, height: 600), as: .png, turned: false)
    #expect(try await open(file).search == .found(0))
  }

  /// Off the middle both ways, so that a box turned over or moved misses it. The
  /// second photo is no larger than a tile, and is looked at once.
  @Test(arguments: [
    (CGSize(width: 1200, height: 900), CGRect(x: 700, y: 100, width: 162, height: 220)),
    (CGSize(width: 512, height: 512), CGRect(x: 150, y: 90, width: 162, height: 220))
  ])
  func `a face is covered where it is`(photo: CGSize, place: CGRect) async throws {
    let drawn = try Picture.face(at: place, on: photo)
    let draft = try await open(Picture.file(drawn, as: .png, turned: false))
    #expect(draft.search == .found(1))
    for spot in DrawnFace.features(of: place) {
      let region = try #require(draft.marks.marks.first?.region)
      let found = CGRect(x: region.left, y: region.top, width: region.width, height: region.height)
      #expect(found.contains(spot))
    }
  }

  /// A look at one tile answers from that tile's own corner.
  @Test func `a face on a tile is found where it is on the tile`() async throws {
    let place = CGRect(x: 700, y: 100, width: 162, height: 220)
    let drawn = try Picture.face(at: place, on: CGSize(width: 1200, height: 900))
    let tile = PhotoRegion(left: 600, top: 40, width: 512, height: 512)
    let faces = try await VisionFaceDetector().faces(in: drawn, on: tile)
    let region = try #require(faces.first)
    #expect(faces.count == 1)
    let found = CGRect(x: region.left, y: region.top, width: region.width, height: region.height)
    for spot in DrawnFace.features(of: place.offsetBy(dx: -tile.left, dy: -tile.top)) {
      #expect(found.contains(spot))
    }
  }

  @Test func `a file that is no picture is refused`() async {
    await #expect(throws: PhotoFailure.unreadable) {
      try await open(Data("not a picture".utf8))
    }
  }

  @MainActor
  @Test func `the simulator has no camera, and says so`() async {
    #expect(!SystemCamera().isPresent)
    guard case .closed = await SystemCamera().takePhoto() else {
      Issue.record("it answered with something else")
      return
    }
  }

  @Test func `the camera's purpose is in the approved words`() {
    #expect(
      Bundle.main.object(forInfoDictionaryKey: "NSCameraUsageDescription") as? String
        == "Take photos of your kit and your closet pieces."
    )
  }
}

/// Pictures to put through it.
private enum Picture {
  static func drawn(width: Int, height: Int, _ draw: (CGContext) -> Void) throws -> CGImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    let size = CGSize(width: width, height: height)
    let image = UIGraphicsImageRenderer(size: size, format: format).image { draw($0.cgContext) }
    return try #require(image.cgImage)
  }

  /// Red, green, blue and grey quarters, read as a page is.
  static func card(width: Int, height: Int) throws -> CGImage {
    try drawn(width: width, height: height) { page in
      for (index, colour) in [UIColor.red, .green, .blue, .gray].enumerated() {
        page.setFillColor(colour.cgColor)
        page.fill(
          CGRect(x: index % 2 * width / 2, y: index / 2 * height / 2, width: width / 2, height: height / 2)
        )
      }
    }
  }

  /// One drawn face on a plain page.
  static func face(at place: CGRect, on photo: CGSize) throws -> CGImage {
    try drawn(width: Int(photo.width), height: Int(photo.height)) { page in
      page.setFillColor(gray: 0.45, alpha: 1)
      page.fill(CGRect(origin: .zero, size: photo))
      DrawnFace(place: place, page: page).draw()
    }
  }

  /// Black and white, eight pixels each.
  static func stripes(width: Int, height: Int) throws -> CGImage {
    try drawn(width: width, height: height) { page in
      page.setFillColor(UIColor.white.cgColor)
      page.fill(CGRect(x: 0, y: 0, width: width, height: height))
      page.setFillColor(UIColor.black.cgColor)
      for left in stride(from: 0, to: width, by: 16) {
        page.fill(CGRect(x: left, y: 0, width: 8, height: height))
      }
    }
  }

  /// A file that says where, when and with what it was taken.
  static func file(_ image: CGImage, as type: UTType, turned: Bool = true) throws -> Data {
    let data = NSMutableData()
    let target = try #require(CGImageDestinationCreateWithData(data, type.identifier as CFString, 1, nil))
    let properties: [CFString: Any] = [
      kCGImagePropertyOrientation: turned ? 6 : 1,
      kCGImagePropertyGPSDictionary: [
        kCGImagePropertyGPSLatitude: 41.88, kCGImagePropertyGPSLatitudeRef: "N",
        kCGImagePropertyGPSLongitude: 87.63, kCGImagePropertyGPSLongitudeRef: "W"
      ],
      kCGImagePropertyExifDictionary: [kCGImagePropertyExifDateTimeOriginal: "2026:01:02 03:04:05"],
      kCGImagePropertyTIFFDictionary: [kCGImagePropertyTIFFMake: "A camera"]
    ]
    CGImageDestinationAddImage(target, image, properties as CFDictionary)
    #expect(CGImageDestinationFinalize(target))
    return data as Data
  }

  static func properties(of file: Data) throws -> [CFString: Any] {
    let source = try #require(CGImageSourceCreateWithData(file as CFData, nil))
    return try #require(CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any])
  }
}

/// A picture's pixels, to look at.
private struct Pixels {
  enum Main { case red, green, blue, none }

  let width: Int
  let height: Int
  private let rowLength: Int
  private let bytes: [UInt8]

  init(_ file: Data) throws {
    let image = try #require(UIImage(data: file))
    // Drawn again, so the bytes lie the same way whatever the file's do.
    let drawn = try Picture.drawn(width: Int(image.size.width), height: Int(image.size.height)) { page in
      page.interpolationQuality = .none
      UIGraphicsPushContext(page)
      image.draw(at: .zero)
      UIGraphicsPopContext()
    }
    width = drawn.width
    height = drawn.height
    rowLength = drawn.bytesPerRow
    bytes = try [UInt8](#require(drawn.dataProvider?.data as Data?))
    #expect(drawn.bitsPerPixel == 32)
    #expect(drawn.byteOrderInfo == .order32Little)
  }

  /// Red, green and blue. The bytes are the other way round.
  private func channels(_ left: Int, _ top: Int) -> [Int] {
    let start = top * rowLength + left * 4
    return bytes[start ..< start + 3].reversed().map(Int.init)
  }

  /// The channel that stands out from both others.
  func main(_ left: Int, _ top: Int) -> Main {
    let found = channels(left, top)
    let names: [Main] = [.red, .green, .blue]
    for (index, name) in names.enumerated() {
      let others = found.indices.filter { $0 != index }
      if others.allSatisfy({ found[index] - found[$0] > 80 }) {
        return name
      }
    }
    return .none
  }

  /// How far the lightest and darkest pixels are apart within 12 of a spot.
  func contrast(_ left: Int, _ top: Int) -> Int {
    let greens = (left - 12 ... left + 12).map { channels($0, top)[1] }
    return (greens.max() ?? 0) - (greens.min() ?? 0)
  }
}
