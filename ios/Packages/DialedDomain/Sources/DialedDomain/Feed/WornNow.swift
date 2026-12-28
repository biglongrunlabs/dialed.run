/// What other runners wore in the weather at a place now.
public struct WornNow: Equatable, Sendable {
  /// Enough runners ran in it to say what they wore without saying who.
  public struct Matched: Equatable, Sendable {
    public let runners: Int
    public let groups: [WornGroup]
    /// What those who got it right wore, in the server's sentence.
    public let summary: String?

    public init(runners: Int, groups: [WornGroup], summary: String?) {
      self.runners = runners
      self.groups = groups
      self.summary = summary
    }
  }

  /// How warm it feels there.
  public let feels: Temperature
  /// What counts as the same.
  public let range: TemperatureRange
  /// Nothing for a kind this build does not know.
  public let precipitation: Precipitation?
  /// How far back the runs go.
  public let days: Int
  /// Nothing where too few ran in it.
  public let matched: Matched?

  public init(
    feels: Temperature, range: TemperatureRange, precipitation: Precipitation?, days: Int,
    matched: Matched?
  ) {
    self.feels = feels
    self.range = range
    self.precipitation = precipitation
    self.days = days
    self.matched = matched
  }

  /// Three days had too few runs, so these go back two weeks.
  public var isWidened: Bool {
    days == 14
  }
}

/// How many of the matched runners wore something of one group.
public struct WornGroup: Equatable, Sendable {
  /// The raw value is the API's.
  public enum Share: String, CaseIterable, Sendable {
    case all
    case most
    case some
  }

  /// "Tops".
  public let name: CopyKey
  public let runners: Int
  public let share: Share

  public init(name: CopyKey, runners: Int, share: Share) {
    self.name = name
    self.runners = runners
    self.share = share
  }
}

public extension WornGroup.Share {
  var words: CopyKey {
    switch self {
    case .all: .conditions(.all)
    case .most: .conditions(.most)
    case .some: .conditions(.some)
    }
  }
}

public extension WornNow {
  /// "44° and damp".
  func matched(in unit: TempUnit) -> Forms {
    Forms(shown: feels.label(in: unit), said: feels.said(in: unit)).adding(" and ", word)
  }

  /// "feels 36° damp".
  func feels(in unit: TempUnit) -> Forms {
    let drawn = Forms(shown: "feels \(feels.label(in: unit))", said: "feels like \(feels.said(in: unit))")
    return drawn.adding(" ", word)
  }

  /// "Same conditions · Feels [41–47°] · damp", with "3 days" after it
  /// `inWindow`.
  func same(in unit: TempUnit, inWindow: Bool) -> Forms {
    let range = range.forms(in: unit)
    return Forms(joining: [
      Forms(CopyKey.conditions(.same).text),
      Forms(shown: "Feels [\(range.shown)]", said: "feels like \(range.said)"),
      word.map { Forms($0) },
      inWindow ? Forms(shown: "\(days)\u{A0}days", said: "\(days) days") : nil
    ].compactMap(\.self))
  }

  private var word: String? {
    precipitation?.word
  }
}

private extension Temperature {
  /// "44 degrees".
  func said(in unit: TempUnit) -> String {
    TemperatureRange(low: self, high: self).forms(in: unit).said
  }
}

private extension Forms {
  func adding(_ joint: String, _ word: String?) -> Forms {
    guard let word else { return self }
    return Forms(shown: shown + joint + word, said: said + joint + word)
  }
}
