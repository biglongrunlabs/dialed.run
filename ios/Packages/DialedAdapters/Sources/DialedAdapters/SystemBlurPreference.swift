public import DialedPlatform
import Foundation

/// Kept in the app's own defaults, under the website's name for it. A test
/// launches with `-dialed.blurFaces off`, which is read before what is kept.
public struct SystemBlurPreference: BlurPreference {
  private static let key = "dialed.blurFaces"
  private static let off = "off"

  public init() {}

  public func isBlurOn() -> Bool {
    UserDefaults.standard.string(forKey: Self.key) != Self.off
  }

  public func remember(isBlurOn: Bool) {
    if isBlurOn {
      UserDefaults.standard.removeObject(forKey: Self.key)
    } else {
      UserDefaults.standard.set(Self.off, forKey: Self.key)
    }
  }
}
