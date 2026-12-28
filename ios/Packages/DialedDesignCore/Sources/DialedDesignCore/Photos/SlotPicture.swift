public import CoreGraphics
public import Foundation
import ImageIO

/// A size in the screen's own pixels.
public struct PixelSize: Equatable, Sendable {
  public let width: Int
  public let height: Int

  /// `scale` is how many pixels the screen has to a point.
  public init(width: Double, height: Double, scale: Double) {
    self.width = Int((width * scale).rounded())
    self.height = Int((height * scale).rounded())
  }
}

/// A photo as its slot shows it: made no larger than fills the slot, then cut to
/// the slot's shape about the middle. The full-size photo is never held, only
/// its file. What was cut off is held as long as the picture is, so there is a
/// limit to that too.
public enum SlotPicture {
  /// Nothing, when the bytes are not a picture.
  public static func filling(_ slot: PixelSize, from bytes: Data) -> CGImage? {
    guard slot.width > 0, slot.height > 0,
          let source = CGImageSourceCreateWithData(bytes as CFData, nil),
          let whole = size(of: source)
    else { return nil }
    // A photo smaller than its slot is not made larger: the screen does that.
    let cover = max(Double(slot.width) / whole.width, Double(slot.height) / whole.height)
    // One many times longer than its slot is shown less sharp, and not held.
    let most = 2 * Double(max(slot.width, slot.height))
    let longest = min(most, max(whole.width, whole.height) * min(1, cover))
    return decoded(source, longest: Int(longest.rounded(.up))).flatMap { cut($0, to: slot) }
  }

  /// The photo's size the right way up.
  private static func size(of source: CGImageSource) -> CGSize? {
    guard let facts = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let width = facts[kCGImagePropertyPixelWidth] as? Double,
          let height = facts[kCGImagePropertyPixelHeight] as? Double
    else { return nil }
    let turn = facts[kCGImagePropertyOrientation] as? Int ?? 1
    // From 5 on, the photo was kept on its side.
    return turn < 5 ? CGSize(width: width, height: height) : CGSize(width: height, height: width)
  }

  private static func decoded(_ source: CGImageSource, longest: Int) -> CGImage? {
    CGImageSourceCreateThumbnailAtIndex(source, 0, [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      // Here, and not on the main thread as it is first drawn.
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: longest
    ] as CFDictionary)
  }

  /// The largest part of the picture with the slot's shape, from its middle.
  private static func cut(_ image: CGImage, to slot: PixelSize) -> CGImage? {
    let width = Double(image.width)
    let height = Double(image.height)
    let scale = min(width / Double(slot.width), height / Double(slot.height))
    let wide = max(1, (Double(slot.width) * scale).rounded())
    let tall = max(1, (Double(slot.height) * scale).rounded())
    return image.cropping(to: CGRect(
      x: ((width - wide) / 2).rounded(.down), y: ((height - tall) / 2).rounded(.down),
      width: wide, height: tall
    ))
  }
}
