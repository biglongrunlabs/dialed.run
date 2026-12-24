/// The temperatures a piece is expected to work at, before any run has said.
/// The tables are the website's (`lib/contracts/thermal.ts`), and golden vectors
/// hold them to it.
public extension WorksAt {
  /// Nothing where the weight is not known, or says nothing of this category.
  static func estimated(
    _ category: GarmentCategory, layer: GarmentLayer?, weight: GarmentWeight?, isWindproof: Bool
  ) -> WorksAt? {
    let isOuter = layer == .outer
    guard let weight, let band = band(category, isOuter: isOuter)?[weight] else { return nil }
    // There is nothing to change into that is lighter than these, or warmer.
    let isWarmest = weight == .light && !isOuter && [.top, .bottom, .socks].contains(category)
    let isColdest = weight == .heavy && isOuter
    // It blocks the wind's chill, so it works at three degrees colder.
    let low = celsius(band.lowerBound) - (isWindproof ? 3 : 0)
    return WorksAt(
      lowC: isColdest ? nil : low, highC: isWarmest ? nil : celsius(band.upperBound)
    )
  }

  /// In Fahrenheit, as the tables were written.
  private static func band(
    _ category: GarmentCategory, isOuter: Bool
  ) -> [GarmentWeight: ClosedRange<Double>]? {
    switch category {
    case .top:
      isOuter
        ? [.light: 43 ... 61, .mid: 25 ... 50, .heavy: 0 ... 36]
        : [.light: 55 ... 79, .mid: 39 ... 59, .heavy: 19 ... 46]
    case .bottom:
      isOuter
        ? [.light: 36 ... 54, .mid: 18 ... 43, .heavy: -4 ... 32]
        : [.light: 50 ... 86, .mid: 28 ... 54, .heavy: 5 ... 39]
    case .headwear: [.light: 39 ... 57, .mid: 21 ... 43, .heavy: -4 ... 28]
    case .neckwear: [.light: 32 ... 50, .mid: 14 ... 39, .heavy: -8 ... 25]
    case .gloves: [.light: 36 ... 54, .mid: 18 ... 41, .heavy: -8 ... 23]
    case .socks: [.light: 46 ... 86, .mid: 25 ... 54, .heavy: 0 ... 39]
    case .accessory, .shoes: nil
    }
  }

  private static func celsius(_ fahrenheit: Double) -> Double {
    ((fahrenheit - 32) * 5 / 9).rounded(.toNearestOrAwayFromZero)
  }
}
