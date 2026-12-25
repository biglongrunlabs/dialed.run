import Foundation

/// Where the runner's profile says they run.
public struct FeedPlace: Equatable, Sendable {
  /// Nothing where the city has only its name.
  public let spot: Spot?
  public let city: String?

  public init(spot: Spot?, city: String?) {
    self.spot = spot
    self.city = city
  }
}

/// A point on the map, never kept finer than two decimals of a degree: about a
/// kilometre, which is all that weather needs.
public struct Spot: Equatable, Sendable {
  public let latitude: Double
  public let longitude: Double

  public init(latitude: Double, longitude: Double) {
    self.latitude = Self.coarse(latitude)
    self.longitude = Self.coarse(longitude)
  }

  private static func coarse(_ degrees: Double) -> Double {
    (degrees * 100).rounded() / 100
  }
}
