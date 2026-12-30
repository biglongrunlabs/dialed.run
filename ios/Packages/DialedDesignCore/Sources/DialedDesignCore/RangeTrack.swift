/// Two thumbs on one track, for a range of whole numbers. The thumbs never
/// cover each other: where the range is narrower than that, they step apart.
public struct RangeTrack: Equatable, Sendable {
  public enum Thumb: Equatable, Sendable {
    case low
    case high
  }

  /// How close two thumbs come, middle to middle.
  public static let gap: Double = 28

  private let bounds: ClosedRange<Int>
  private let width: Double

  public init(_ bounds: ClosedRange<Int>, width: Double) {
    self.bounds = bounds
    self.width = width
  }

  /// Where the two thumbs' middles are. A number past an end sits at that end.
  public func places(of picked: ClosedRange<Int>) -> (low: Double, high: Double) {
    let low = place(of: picked.lowerBound)
    let high = place(of: picked.upperBound)
    let short = max(Self.gap - (high - low), 0)
    // Each goes half the way, and one with no room leaves its half to the other.
    let start = max(min(low - short / 2, width - Self.gap), 0)
    return (start, short == 0 ? high : start + Self.gap)
  }

  /// The thumb a drag that starts here moves. Between two on one number it is
  /// the one on that side.
  public func nearest(to place: Double, of picked: ClosedRange<Int>) -> Thumb {
    let (low, high) = places(of: picked)
    return place - low < high - place ? .low : .high
  }

  /// The number a thumb let go of here is for.
  public func value(at place: Double) -> Int {
    guard width > 0 else { return bounds.lowerBound }
    let steps = Double(bounds.upperBound - bounds.lowerBound)
    let step = (min(max(place / width, 0), 1) * steps).rounded()
    return bounds.lowerBound + Int(step)
  }

  /// The range once a thumb is moved. It stops at the other one.
  public func moving(_ thumb: Thumb, to value: Int, of picked: ClosedRange<Int>) -> ClosedRange<Int> {
    switch thumb {
    case .low: min(max(value, bounds.lowerBound), picked.upperBound) ... picked.upperBound
    case .high: picked.lowerBound ... max(min(value, bounds.upperBound), picked.lowerBound)
    }
  }

  private func place(of value: Int) -> Double {
    let steps = Double(max(bounds.upperBound - bounds.lowerBound, 1))
    let held = min(max(value, bounds.lowerBound), bounds.upperBound)
    return Double(held - bounds.lowerBound) / steps * width
  }
}
