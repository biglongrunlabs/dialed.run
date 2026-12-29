import Foundation

/// How hard a run is meant to be, or was. The raw value is the API's.
public enum Effort: String, CaseIterable, Sendable {
  case easy
  case steady
  case workout
  case race

  public var label: String {
    rawValue.capitalized
  }

  /// "Dress lighter for harder runs: a workout feels about 9° warmer."
  public static func line(in unit: TempUnit) -> Forms {
    let step = Temperature.difference(ofCelsius: workoutWarmthC, in: unit)
    return Forms(
      shown: "Dress lighter for harder runs: a workout feels about \(step.shown) warmer.",
      said: "Dress lighter for harder runs: a workout feels about \(step.said) warmer."
    )
  }

  /// How much warmer than it feels a workout is dressed for.
  private static let workoutWarmthC = 5.0
}
