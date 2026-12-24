public import CoreGraphics
public import DialedDomain
public import DialedPlatform
import Foundation
import ImageIO

/// A `FaceDetector` that answers with the faces it was given.
public struct FakeFaceDetector: FaceDetector {
  private struct Unavailable: Error {}

  private let found: [PhotoRegion]?

  public init(_ found: [PhotoRegion]) {
    self.found = found
  }

  private init() {
    found = nil
  }

  /// One that can never look.
  public static let unavailable = FakeFaceDetector()

  public func faces(in _: CGImage, on part: PhotoRegion) async throws -> [PhotoRegion] {
    guard let found else { throw Unavailable() }
    // The first look is at the whole photo, and it is enough.
    return part.width > 512 || part.height > 512 ? found : []
  }
}

/// What a pretend camera does. The raw value is what `-FakeCamera` takes.
public enum CameraFixture: String, CaseIterable, Sendable {
  /// It takes a plain test card.
  case photo
  case closed
  case denied
  case missing
}

/// A `Camera` for the simulator, which has none.
public struct FakeCamera: Camera {
  private let fixture: CameraFixture

  public init(_ fixture: CameraFixture) {
    self.fixture = fixture
  }

  public var isPresent: Bool {
    fixture != .missing
  }

  public func takePhoto() async -> CameraAnswer {
    switch (fixture, TestCard.pixels) {
    case let (.photo, card?): .taken(OriginalPhoto(pixels: card))
    case (.denied, _): .off
    case (.photo, nil), (.closed, _), (.missing, _): .closed
    }
  }
}

/// Four coloured quarters, so a turned or mirrored photo shows. It is written
/// as a portable pixmap: a line of text, then three bytes a pixel.
enum TestCard {
  static let width = 240
  static let height = 320

  static var pixels: CGImage? {
    let red = row([200, 50, 50], [50, 150, 80])
    let blue = row([50, 80, 200], [230, 200, 80])
    let rows = [red, blue].flatMap { Array(repeating: $0, count: height / 2) }
    let file = Data("P6 \(width) \(height) 255\n".utf8) + rows.joined()
    return CGImageSourceCreateWithData(file as CFData, nil).flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) }
  }

  private static func row(_ left: [UInt8], _ right: [UInt8]) -> [UInt8] {
    [left, right].flatMap { colour in Array(repeating: colour, count: width / 2).flatMap(\.self) }
  }
}
