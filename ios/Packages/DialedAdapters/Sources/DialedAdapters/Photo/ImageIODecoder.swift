public import CoreGraphics
public import DialedPlatform
public import Foundation
import ImageIO

/// Reads a picture file at the size it is needed, so a very large one is
/// never held whole.
public struct ImageIODecoder: PhotoDecoder {
  public init() {}

  public func pixels(of file: Data, longEdge: Int) throws -> CGImage {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: longEdge,
      kCGImageSourceShouldCacheImmediately: true
    ]
    guard let source = CGImageSourceCreateWithData(file as CFData, nil),
          let pixels = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    else { throw PhotoFailure.unreadable }
    return pixels
  }
}
