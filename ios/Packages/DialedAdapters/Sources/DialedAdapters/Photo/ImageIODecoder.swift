public import CoreGraphics
public import DialedPlatform
public import Foundation
import ImageIO
import UIKit
import UniformTypeIdentifiers

/// Reads a picture file at the size it is needed, so a very large one is
/// never held whole.
public struct ImageIODecoder: PhotoDecoder {
  public init() {}

  public func pixels(of file: Data, longEdge: Int) throws -> CGImage {
    guard let source = CGImageSourceCreateWithData(file as CFData, nil) else { throw PhotoFailure.unreadable }
    let type = CGImageSourceGetType(source) as String?
    let isTurnedByImageIO = type.map(Self.turnedByImageIO.contains) ?? false
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: isTurnedByImageIO,
      kCGImageSourceThumbnailMaxPixelSize: longEdge,
      kCGImageSourceShouldCacheImmediately: true
    ]
    guard let pixels = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    else { throw PhotoFailure.unreadable }
    return isTurnedByImageIO ? pixels : try Self.upright(pixels, marked: Self.mark(of: source))
  }

  /// The kinds a camera writes, which ImageIO's own option turns upright. Inside
  /// an app that option leaves a turned PNG on its side, so every other kind is
  /// turned here.
  private static let turnedByImageIO: Set = [
    UTType.jpeg.identifier, UTType.heic.identifier, UTType.heif.identifier
  ]

  /// What each mark a file can carry means to UIKit.
  private static let marks: [Int: UIImage.Orientation] = [
    1: .up, 2: .upMirrored, 3: .down, 4: .downMirrored,
    5: .leftMirrored, 6: .right, 7: .rightMirrored, 8: .left
  ]

  /// How the file says its picture is turned. With no mark, or one that means
  /// nothing, it is upright already.
  private static func mark(of source: CGImageSource) -> UIImage.Orientation {
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    let mark = properties?[kCGImagePropertyOrientation] as? Int
    return mark.flatMap { marks[$0] } ?? .up
  }

  private static func upright(_ pixels: CGImage, marked mark: UIImage.Orientation) throws -> CGImage {
    guard mark != .up else { return pixels }
    let turned = UIImage(cgImage: pixels, scale: 1, orientation: mark)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.preferredRange = .standard
    let drawn = UIGraphicsImageRenderer(size: turned.size, format: format).image { _ in
      turned.draw(at: .zero)
    }
    guard let upright = drawn.cgImage else { throw PhotoFailure.unreadable }
    return upright
  }
}
