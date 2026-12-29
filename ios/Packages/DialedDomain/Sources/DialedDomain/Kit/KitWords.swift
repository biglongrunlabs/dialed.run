public extension CopyKey {
  /// Nothing for a group this build does not know.
  static func group(_ name: String) -> CopyKey? {
    let words: [String: LogCopy] = [
      "tops": .tops, "bottoms": .bottoms, "outer": .outer, "hands_head": .handsHead,
      "shoes": .shoes, "socks_extras": .socksExtras
    ]
    return words[name].map(log)
  }

  static func effort(_ effort: Effort) -> CopyKey {
    switch effort {
    case .easy: log(.easy)
    case .steady: log(.steady)
    case .workout: log(.workout)
    case .race: log(.race)
    }
  }

  static func audience(_ audience: WritableAudience) -> CopyKey {
    switch audience {
    case .private: log(.onlyYou)
    case .runners: log(.shared)
    case .world: log(.open)
    }
  }

  /// These words, with the audience's name in them.
  func naming(_ audience: WritableAudience) -> String {
    text.replacing("{audience}", with: CopyKey.audience(audience).text)
  }

  static func audienceWhy(_ audience: WritableAudience) -> CopyKey {
    switch audience {
    case .private: log(.onlyYouWhy)
    case .runners: log(.sharedWhy)
    case .world: log(.openWhy)
    }
  }

  static func flag(_ flag: PieceFlag?) -> CopyKey {
    switch flag {
    case nil: log(.fine)
    case .tooMuch: log(.tooMuch)
    case .notEnough: log(.notEnough)
    }
  }
}

public extension RunConditions {
  /// "41°F damp" drawn, "41 degrees Fahrenheit, damp" said.
  func reading(in unit: TempUnit) -> Forms {
    let word = unit == .fahrenheit ? "Fahrenheit" : "Celsius"
    return Forms(
      shown: "\(temperature.label(in: unit))\(unit.rawValue.uppercased()) \(sky.rawValue)",
      said: "\(Wording.degrees(temperature.whole(in: unit))) \(word), \(sky.rawValue)"
    )
  }

  /// "feels 36°" drawn, "feels like 36 degrees" said.
  func feels(in unit: TempUnit) -> Forms {
    Forms(
      shown: "feels \(feelsLike.label(in: unit))",
      said: "feels like \(Wording.degrees(feelsLike.whole(in: unit)))"
    )
  }

  /// "feels 36° damp", which is what the closet is matched against.
  func matched(in unit: TempUnit) -> Forms {
    let feels = feels(in: unit)
    return Forms(
      shown: "\(feels.shown) \(sky.rawValue)", said: "\(feels.said), \(sky.rawValue)"
    )
  }
}

public extension Kit {
  /// "6.2 at 41°" drawn, "6.2 miles at 41 degrees" said; the distance alone
  /// with no weather.
  func headline(in units: Units) -> Forms {
    let far = distance.forms(in: units.distance)
    guard let temperature = conditions?.temperature else { return far }
    let degrees = temperature.whole(in: units.temperature)
    return Forms(
      shown: "\(distance.number(in: units.distance)) at \(temperature.label(in: units.temperature))",
      said: "\(far.said) at \(Wording.degrees(degrees))"
    )
  }
}

/// How the runner called their other runs in a band.
public struct BandHistory: Equatable, Sendable {
  /// "No runs in this band yet." Nothing where there are some.
  public let none: Forms?
  /// "[38–46°] · 2 cold · 5 dialed · 1 warm".
  public let counts: Forms

  public init(band: Forms, counts: [Verdict: Int]) {
    let sides = VerdictSide.allCases.map { side in
      counts.filter { $0.key.side == side }.values.reduce(0, +)
    }
    let words = zip(sides, ["cold", "dialed", "warm"]).map { "\($0) \($1)" }
    self.counts = Forms(
      shown: (["[\(band.shown)]"] + words).joined(separator: " · "),
      said: ([band.said] + words).joined(separator: ", ")
    )
    none = sides.allSatisfy { $0 == 0 }
      ? Forms(
        shown: CopyKey.log(.noHistory).text,
        said: CopyKey.log(.noHistorySaid).text.replacing("{band}", with: band.said)
      ) : nil
  }
}

public extension BandWear {
  /// "Rover is now 8 of 9 in 38–46°."
  func noted(_ name: String, in band: Forms) -> Forms {
    func filled(_ words: LogCopy, _ band: String) -> String {
      CopyKey.log(words).text
        .replacing("{worn}", with: "\(worn)").replacing("{total}", with: "\(total)")
        .replacing("{band}", with: band).replacing("{name}", with: name)
    }
    return Forms(shown: filled(.notedCount, band.shown), said: filled(.notedCountSaid, band.said))
  }
}

public extension Chip {
  /// "Rover too much", "cold first mile".
  func words(on pieces: [KitPiece]) -> String {
    switch self {
    case let .flag(id, flag):
      let names = pieces.filter { $0.id == id }.map(\.name)
      return (names + [CopyKey.flag(flag).text.lowercased()]).joined(separator: " ")
    case let .tag(tag): return tag.label
    }
  }
}
