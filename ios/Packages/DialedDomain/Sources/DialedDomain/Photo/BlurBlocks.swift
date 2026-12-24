/// A rectangle of the photo and the few blocks its pixels are reduced to.
/// Blocks and not a soft blur: what is thrown away cannot be brought back.
///
/// It is in whole pixels, taken outwards, so no edge of a face is left half
/// covered.
public struct BlurBlocks: Hashable, Sendable {
  public let left: Int
  public let top: Int
  public let width: Int
  public let height: Int
  public let columns: Int
  public let rows: Int

  static let across = 6

  /// Nil for a mark that is not on the photo.
  init?(_ mark: BlurMark, on size: PhotoSize) {
    let region = mark.source == .detected ? mark.region.padded() : mark.region
    guard let shape = region.clamped(to: size) else { return nil }
    left = Int(shape.left.rounded(.down))
    top = Int(shape.top.rounded(.down))
    width = Int((shape.left + shape.width).rounded(.up)) - left
    height = Int((shape.top + shape.height).rounded(.up)) - top
    columns = Self.across
    rows = max(1, Rounding.whole(shape.height / shape.width * Double(Self.across)))
  }
}
