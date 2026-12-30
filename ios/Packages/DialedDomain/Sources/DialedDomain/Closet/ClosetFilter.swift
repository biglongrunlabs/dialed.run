/// How well a piece is known, from how many of its runs have a verdict.
public enum PieceCoverage: CaseIterable, Sendable {
  case covered
  case partial
  case untested

  public init(judged: Int) {
    self = judged >= 3 ? .covered : judged > 0 ? .partial : .untested
  }
}

/// The order the closet is read in.
public enum ClosetSort: CaseIterable, Sendable {
  case group
  case mostDialed
}

/// What the closet is narrowed to (round 73, item 16).
public struct ClosetFilter: Equatable, Sendable {
  public var group: String?
  public var coverage: PieceCoverage?
  /// A retired piece is left out until it is asked for. That is not counted as
  /// a filter, and clearing the filters does not change it.
  public var isRetiredShown = false
  /// The temperatures asked for. An end not asked for is open.
  public private(set) var coldest: Temperature?
  public private(set) var warmest: Temperature?

  public init() {}

  /// How many filters are on.
  public var count: Int {
    [group != nil, coverage != nil, worksAt != nil].count { $0 }
  }

  public var worksAt: WorksAt? {
    WorksAt(lowC: coldest?.celsius, highC: warmest?.celsius)
  }

  public mutating func clear() {
    self = ClosetFilter(isRetiredShown: isRetiredShown)
  }

  /// Asks for whole degrees in the runner's unit. An end put back at the
  /// closet's own is let go of.
  public mutating func ask(
    for degrees: ClosedRange<Int>, of span: ClosedRange<Int>, in unit: TempUnit
  ) {
    coldest = degrees.lowerBound > span.lowerBound
      ? Temperature(Double(degrees.lowerBound), in: unit) : nil
    warmest = degrees.upperBound < span.upperBound
      ? Temperature(Double(degrees.upperBound), in: unit) : nil
  }

  /// The degrees asked for, with the closet's own for an open end.
  public func degrees(of span: ClosedRange<Int>, in unit: TempUnit) -> ClosedRange<Int> {
    let low = min(coldest?.whole(in: unit) ?? span.lowerBound, span.upperBound)
    let high = max(warmest?.whole(in: unit) ?? span.upperBound, low)
    return low ... high
  }

  public func admits(_ piece: ClosetPiece) -> Bool {
    isRetiredShown || !piece.isRetired
  }

  public func matches(_ piece: ClosetPiece) -> Bool {
    admits(piece) && piece.group == group ?? piece.group
      && piece.coverage == coverage ?? piece.coverage && worksWhereAsked(piece)
  }

  private func worksWhereAsked(_ piece: ClosetPiece) -> Bool {
    guard let worksAt else { return true }
    return piece.worksAt?.overlaps(worksAt) ?? false
  }

  private init(isRetiredShown: Bool) {
    self.isRetiredShown = isRetiredShown
  }
}

public extension ClosetPiece {
  var coverage: PieceCoverage {
    PieceCoverage(judged: record?.judged ?? 0)
  }
}
