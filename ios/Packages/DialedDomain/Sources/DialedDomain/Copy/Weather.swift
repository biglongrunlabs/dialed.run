/// The credit the weather's licence asks for beside its data (D-144).
public enum WeatherCopy: String, CaseIterable, Sendable {
  case credit = "Weather data provided by Visual Crossing"
  /// The end of the sentence, drawn where there is no room for all of it.
  case creditLabel = "Visual Crossing"
}

public extension CopyKey {
  static func weather(_ words: WeatherCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }
}
