public import CoreGraphics
public import DialedDomain
public import DialedPlatform
public import Foundation
import UIKit

/// Draws a photo with each covered part shrunk to a few pixels and drawn back
/// over itself, so the detail under it is gone.
public struct BlockRenderer: BlurRenderer {
  public init() {}

  public func jpeg(of photo: CGImage, covering blocks: [BlurBlocks], quality: Double) throws -> Data {
    let covers = try blocks.map { try (place: $0.place, picture: Self.reduced(photo, to: $0)) }
    let whole = CGRect(x: 0, y: 0, width: photo.width, height: photo.height)
    return Self.canvas(whole.size).jpegData(withCompressionQuality: quality) { page in
      UIImage(cgImage: photo).draw(in: whole)
      page.cgContext.interpolationQuality = .none
      for cover in covers {
        cover.picture.draw(in: cover.place)
      }
    }
  }

  private static func reduced(_ photo: CGImage, to blocks: BlurBlocks) throws -> UIImage {
    guard let part = photo.cropping(to: blocks.place) else { throw PhotoFailure.unreadable }
    let size = CGSize(width: blocks.columns, height: blocks.rows)
    return canvas(size).image { page in
      page.cgContext.interpolationQuality = .high
      UIImage(cgImage: part).draw(in: CGRect(origin: .zero, size: size))
    }
  }

  /// One pixel to a point, in sRGB, with nothing see-through.
  private static func canvas(_ size: CGSize) -> UIGraphicsImageRenderer {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    format.preferredRange = .standard
    return UIGraphicsImageRenderer(size: size, format: format)
  }
}

private extension BlurBlocks {
  var place: CGRect {
    CGRect(x: left, y: top, width: width, height: height)
  }
}
