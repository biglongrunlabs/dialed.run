public import DialedDomain

/// What Your conditions says of the weather at a place, in the words it is
/// drawn and said in.
public struct ConditionsPage: Equatable, Sendable {
  /// How many of the matched runners wore something of one group.
  public struct Bar: Equatable, Identifiable, Sendable {
    public let name: CopyKey
    public let share: WornGroup.Share
    /// "5/6" drawn, "5 of 6 runners" said.
    public let count: Forms
    /// From 0 to 1.
    public let part: Double

    public var id: String {
      name.text
    }
  }

  /// "Same conditions · Feels [41–47°] · damp · 3 days".
  public let same: Forms
  /// "6 runners logged this", or that there are too few.
  public let headline: Forms
  public let why: Forms
  /// Whether enough ran in it to say what they wore.
  public let isMatched: Bool
  public let bars: [Bar]
  public let summary: String?

  init(_ worn: WornNow, in unit: TempUnit) {
    let weather = worn.matched(in: unit)
    same = worn.same(in: unit, inWindow: worn.matched != nil)
    isMatched = worn.matched != nil
    guard let matched = worn.matched else {
      headline = ConditionsCopy.tooFew.filled([:])
      why = ConditionsCopy.fewer.filled(["conditions": weather])
      bars = []
      summary = nil
      return
    }
    headline = ConditionsCopy.logged.filled(["count": Forms("\(matched.runners)")])
    let window: ConditionsCopy = worn.isWidened ? .inTwoWeeks : .inThreeDays
    why = window.filled(["conditions": weather])
    bars = matched.groups.map { Bar($0, of: matched.runners) }
    summary = matched.summary
  }
}

private extension ConditionsPage.Bar {
  init(_ group: WornGroup, of all: Int) {
    let count = Forms("\(group.runners)")
    let said = ConditionsCopy.outOf.filled(["count": count, "all": Forms("\(all)")]).said
    self.init(
      name: group.name, share: group.share,
      count: Forms(shown: "\(group.runners)/\(all)", said: said),
      part: min(1, Double(group.runners) / Double(max(1, all)))
    )
  }
}

/// The line over the feed: how many ran in the weather at the runner's saved
/// place.
public struct ConditionsLine: Equatable, Sendable {
  public let same: Forms
  public let sentence: Forms

  /// Nothing where too few matched.
  init?(_ worn: WornNow, in unit: TempUnit) {
    guard let matched = worn.matched else { return nil }
    same = worn.same(in: unit, inWindow: false)
    let window: ConditionsCopy = worn.isWidened ? .lineInTwoWeeks : .lineInThreeDays
    sentence = window.filled([
      "count": Forms("\(matched.runners)"), "conditions": worn.feels(in: unit)
    ])
  }
}
