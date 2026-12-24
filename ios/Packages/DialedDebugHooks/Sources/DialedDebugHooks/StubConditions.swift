#if DEBUG
  import DialedDomain
  import Feed

  extension StubScenario {
    /// Where the stub runner runs: nowhere yet, in a scenario about that.
    var place: FeedPlace {
      self == .conditionsNoCity
        ? FeedPlace(spot: nil, city: nil)
        : FeedPlace(
          spot: Spot(latitude: 45.52, longitude: -122.68),
          city: "Portland, Multnomah County, Oregon, United States"
        )
    }

    var worn: WornNow? {
      switch self {
      case .conditionsMatched: Self.matched(days: 3)
      case .conditionsWidened: Self.matched(days: 14)
      case .conditionsTooFew: Self.now(days: 14, nil)
      default: nil
      }
    }

    static func matched(days: Int) -> WornNow {
      now(days: days, .init(
        runners: 6,
        groups: [
          WornGroup(name: .closetGroup(.tops), runners: 6, share: .all),
          WornGroup(name: .closetGroup(.bottoms), runners: 5, share: .most),
          WornGroup(name: .closetGroup(.handsHead), runners: 2, share: .some)
        ],
        summary: "Most got it right in long sleeve and shorts. Some added gloves."
      ))
    }

    private static func now(days: Int, _ matched: WornNow.Matched?) -> WornNow {
      WornNow(
        feels: Temperature(celsius: 6.5),
        range: TemperatureRange(low: Temperature(celsius: 5), high: Temperature(celsius: 8.5)),
        precipitation: .damp, days: days, matched: matched
      )
    }
  }
#endif
