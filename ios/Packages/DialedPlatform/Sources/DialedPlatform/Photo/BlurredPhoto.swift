public import Foundation

/// A photo that may leave the phone or be written to it. Whatever sends or
/// stores a photo takes this type and never `Data`, and only `PhotoDraft` can
/// make one.
public struct BlurredPhoto: Hashable, Sendable {
  public enum Blur: Sendable {
    /// The faces found and the runner's own marks are covered.
    case checked
    /// The phone could not look for faces. Only the runner's marks are covered.
    case unchecked
    /// The runner turned blur off for this photo.
    case off
  }

  /// A JPEG within `PhotoLimits`, holding pixels and nothing about them.
  public let jpeg: Data
  public let blur: Blur
}
