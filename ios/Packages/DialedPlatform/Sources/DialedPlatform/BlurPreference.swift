/// Whether this phone's runner wants faces blurred. Only a refusal is kept, and
/// anything that cannot be read means on.
public protocol BlurPreference: Sendable {
  func isBlurOn() -> Bool
  func remember(isBlurOn: Bool)
}
