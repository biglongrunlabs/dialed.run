// Written by scripts/ios-golden-vectors.ts from openapi/v1.json.

/// The limits the server holds a photo to.
public enum PhotoLimits {
  /// The most bytes a photo may be sent as.
  public static let maxBytes = 10_485_760
  /// The longest edge, in pixels, a photo is scaled down to before it is sent.
  public static let longEdge = 2048
  /// How many photos a kit holds.
  public static let perKit = 4
}
