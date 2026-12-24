/// The cut a brand names, which makes it a product of its own.
public enum ProductGender: String, CaseIterable, Sendable {
  case men
  case women
  case unisex
  case kids

  private var words: [String] {
    switch self {
    case .men: ["men's", "mens", "men", "male", "m's"]
    case .women: ["women's", "womens", "women", "female", "ladies", "w's"]
    case .unisex: ["unisex"]
    case .kids: ["kids'", "kids", "youth", "boys'", "girls'", "junior"]
    }
  }

  /// The gender a name starts or ends with: "Men's Rover Tee", "Rover Tee |
  /// Women's". A word inside a name is not one ("Mensa Tee"), and neither is a
  /// name with nothing else in it.
  public init?(named name: String) {
    let parts = name.split(whereSeparator: \.isWhitespace).map(String.init)
    let leads = Self.word(parts.first)
    let isDivided = parts.dropFirst().first.map(Self.isDivider) == true
    if let leads, Self.names(parts.dropFirst(isDivided ? 2 : 1)) {
      self = leads
      return
    }
    guard
      let trails = Self.word(parts.last), parts.dropLast().last.map(Self.isDivider) == true,
      Self.names(parts.dropLast(2))
    else { return nil }
    self = trails
  }

  private static func word(_ text: String?) -> ProductGender? {
    let word = text?.lowercased().replacing("\u{2019}", with: "'")
    return allCases.first { gender in gender.words.contains { $0 == word } }
  }

  private static func isDivider(_ part: String) -> Bool {
    ["|", "-", "\u{2013}", "\u{2014}"].contains(part)
  }

  /// Whether anything in it can be read as a name.
  private static func names(_ parts: some Sequence<String>) -> Bool {
    parts.contains { $0.contains { $0.isLetter || $0.isNumber } }
  }
}
