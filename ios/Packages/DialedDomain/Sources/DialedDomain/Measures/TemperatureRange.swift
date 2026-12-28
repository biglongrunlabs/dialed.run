/// The temperatures a run or a band covers, coldest first.
public struct TemperatureRange: Equatable, Sendable {
  public let low: Temperature
  public let high: Temperature

  public init(low: Temperature, high: Temperature) {
    self.low = low
    self.high = high
  }

  /// "38–46°" drawn, "38 to 46 degrees" said. Two ends that read the same are
  /// one temperature: "41°".
  public func forms(in unit: TempUnit) -> Forms {
    let coldest = low.whole(in: unit)
    let warmest = high.whole(in: unit)
    if coldest == warmest {
      return Forms(shown: low.label(in: unit), said: Wording.degrees(coldest))
    }
    return Forms(
      shown: "\(Wording.drawn(coldest))–\(Wording.drawn(warmest))°",
      said: "\(Wording.signed(coldest)) to \(Wording.degrees(warmest))"
    )
  }
}
