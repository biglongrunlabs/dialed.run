/// The weather a run was in: its starting hour, and the least and most it felt
/// like over the run.
public struct RunConditions: Equatable, Sendable {
  public let temperature: Temperature
  public let feelsLike: Temperature
  public let sky: Sky
  public let coldest: Temperature
  public let warmest: Temperature
  /// The weather provider's reading, which is credited where it is shown,
  /// rather than one its runner set.
  public let isProviders: Bool

  public init(
    temperature: Temperature, feelsLike: Temperature, sky: Sky, coldest: Temperature,
    warmest: Temperature, isProviders: Bool
  ) {
    self.temperature = temperature
    self.feelsLike = feelsLike
    self.sky = sky
    self.coldest = coldest
    self.warmest = warmest
    self.isProviders = isProviders
  }

  /// The 5 °C band the run is in, before it has a verdict.
  public var band: Band {
    Band(containing: feelsLike)
  }

  /// The band the run is counted in once it has a verdict. A cold one is read
  /// at the run's coldest and a warm one at its warmest (D-165).
  public func band(judged verdict: Verdict) -> Band {
    switch verdict.side {
    case .cold: Band(containing: coldest)
    case .dialed: band
    case .warm: Band(containing: warmest)
    }
  }
}

/// How wet a run was, as the website words it.
public enum Sky: String, CaseIterable, Sendable {
  case dry
  case damp
  case wet

  public init(precipitation millimetres: Double) {
    self =
      switch millimetres {
      case ...0.1: .dry
      case ...2.5: .damp
      default: .wet
      }
  }
}
