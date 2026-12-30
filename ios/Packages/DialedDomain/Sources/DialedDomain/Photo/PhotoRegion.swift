/// A rectangle in a photo's pixels, from its top left. The rules in this
/// folder are the web's (`src/modules/safety/blur/`), held to it by
/// `Golden/photo.json`.
public struct PhotoRegion: Hashable, Sendable {
  public let left: Double
  public let top: Double
  public let width: Double
  public let height: Double

  public init(left: Double, top: Double, width: Double, height: Double) {
    self.left = left
    self.top = top
    self.width = width
    self.height = height
  }

  /// A detector's box is tight around the features. Grown by this, it covers
  /// the hair, the ears and the jaw too.
  static let detectionPadding = 0.35

  func padded() -> PhotoRegion {
    let growX = width * Self.detectionPadding
    let growY = height * Self.detectionPadding
    return PhotoRegion(
      left: left - growX / 2, top: top - growY / 2, width: width + growX, height: height + growY
    )
  }

  /// The part of it on the photo, or nil when none is.
  func clamped(to size: PhotoSize) -> PhotoRegion? {
    let nearX = max(0, left)
    let nearY = max(0, top)
    let farX = min(Double(size.width), left + width)
    let farY = min(Double(size.height), top + height)
    guard farX > nearX, farY > nearY else { return nil }
    return PhotoRegion(left: nearX, top: nearY, width: farX - nearX, height: farY - nearY)
  }

  func contains(left pointLeft: Double, top pointTop: Double) -> Bool {
    (left ... left + width).contains(pointLeft) && (top ... top + height).contains(pointTop)
  }
}

/// A photo's sides in pixels, the right way up.
public struct PhotoSize: Hashable, Sendable {
  public let width: Int
  public let height: Int

  public init(width: Int, height: Int) {
    self.width = width
    self.height = height
  }

  /// Scaled down so that its longest edge is `edge`. Never scaled up.
  public func fitted(within edge: Int) -> PhotoSize {
    let scale = min(1, Double(edge) / Double(max(width, height)))
    return PhotoSize(
      width: max(1, Rounding.whole(Double(width) * scale)),
      height: max(1, Rounding.whole(Double(height) * scale))
    )
  }
}
