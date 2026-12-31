/// The temperatures a piece works at. It has one end at least.
public struct WorksAt: Codable, Equatable, Sendable {
  private let lowC: Double?
  private let highC: Double?

  /// Nothing where neither end is known.
  public init?(lowC: Double?, highC: Double?) {
    if lowC == nil, highC == nil {
      return nil
    }
    self.lowC = lowC
    self.highC = highC
  }

  /// The coldest and the warmest end any of these has, in whole degrees.
  /// Nothing where there are none.
  public static func span(of ranges: [WorksAt], in unit: TempUnit) -> ClosedRange<Int>? {
    let ends = ranges.flatMap { [$0.lowC, $0.highC].compactMap(\.self) }
      .map { Temperature(celsius: $0).whole(in: unit) }
    guard let low = ends.min(), let high = ends.max() else { return nil }
    return low ... high
  }

  /// An end by itself, as it is said: "34 degrees".
  public static func said(_ degrees: Int) -> String {
    Wording.degrees(degrees)
  }

  /// Whether they share a degree. An open end goes on for ever.
  public func overlaps(_ other: WorksAt) -> Bool {
    (highC ?? .infinity) >= (other.lowC ?? -.infinity)
      && (lowC ?? -.infinity) <= (other.highC ?? .infinity)
  }

  /// "38–46°", "40°+" or "under 58°" drawn; "38 to 46 degrees", "40 degrees
  /// and up" or "under 58 degrees" said.
  public func forms(in unit: TempUnit) -> Forms {
    let low = lowC.map { Temperature(celsius: $0).whole(in: unit) }
    let high = Temperature(celsius: highC ?? 0).whole(in: unit)
    guard let low else {
      return Forms(shown: "under \(Wording.drawn(high))°", said: "under \(Wording.degrees(high))")
    }
    if highC == nil {
      return Forms(shown: "\(Wording.drawn(low))°+", said: "\(Wording.degrees(low)) and up")
    }
    return Forms(
      shown: "\(Wording.drawn(low))–\(Wording.drawn(high))°",
      said: "\(Wording.signed(low)) to \(Wording.degrees(high))"
    )
  }
}
