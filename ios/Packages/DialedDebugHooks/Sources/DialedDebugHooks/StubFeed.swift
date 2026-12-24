#if DEBUG
  import DialedDomain
  import Foundation

  extension StubScenario {
    private static let secondPage = "2"

    /// The runs a scenario's feed has, ending a while before `now`.
    func feed(after cursor: String?, at now: Date) -> FeedPage {
      switch self {
      case .feedFull, .feedNoMore:
        if cursor == nil {
          FeedPage(posts: Self.latest(now), next: Self.secondPage, following: 3)
        } else {
          FeedPage(posts: Self.older(now), next: nil, following: 3)
        }
      case .feedQuiet: FeedPage(posts: [], next: nil, following: 2)
      default: FeedPage(posts: [], next: nil, following: 0)
      }
    }

    private static func latest(_ now: Date) -> [Post] {
      [
        post(
          "1", by: "dana_k", hoursBefore: 2, now, miles: 8.1, weather(5, 5, "Light rain"), .dialed,
          photos: ["a", "b"]
        ),
        post(
          "2", by: "mark_t", hoursBefore: 26, now, miles: 5.4, weather(7, 10, "Clear"), .bitWarm,
          device: "Garmin Forerunner 265"
        )
      ]
    }

    private static func older(_ now: Date) -> [Post] {
      [
        post(
          "3", by: "stub", hoursBefore: 50, now, miles: 3.1, weather(-4, -1, "Snow"), .wayCold,
          isOwn: true, isUnderReview: true
        ),
        post("4", by: nil, hoursBefore: 300, now, miles: 6.2)
      ]
    }

    private static func post(
      _ id: String, by handle: String?, hoursBefore hours: Double, _ now: Date, miles: Double,
      _ conditions: Post.Conditions? = nil, _ verdict: Verdict? = nil, photos: [String] = [],
      device: String? = nil, isOwn: Bool = false, isUnderReview: Bool = false
    ) -> Post {
      Post(
        id: id, handle: handle, isOwn: isOwn,
        day: RunDay(
          startedAt: now.addingTimeInterval(-hours * 3600), observedZone: nil, runnerZone: nil
        ),
        distance: Distance(metres: miles * 1609.34), isIndoor: conditions == nil, device: device,
        conditions: conditions, verdict: verdict, photos: photos, isUnderReview: isUnderReview
      )
    }

    private static func weather(_ low: Double, _ high: Double, _ sky: String) -> Post.Conditions {
      let range = TemperatureRange(low: Temperature(celsius: low), high: Temperature(celsius: high))
      return .init(range: range, sky: sky, isProviders: true)
    }
  }
#endif
