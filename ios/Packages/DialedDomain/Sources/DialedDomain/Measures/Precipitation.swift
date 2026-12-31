/// How wet it was, as runs are compared. The raw value is the API's.
public enum Precipitation: String, CaseIterable, Sendable {
  case dry
  case damp
  case wet

  /// As a sentence has it: "36° and damp".
  public var word: String {
    self == .wet ? "rain" : rawValue
  }
}
