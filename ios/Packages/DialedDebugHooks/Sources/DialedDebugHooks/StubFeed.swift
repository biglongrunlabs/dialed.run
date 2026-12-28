#if DEBUG
  import DialedAPI
  import DialedDomain
  import Foundation

  extension StubScenario {
    private static let secondPage = "2"

    /// The runs a scenario's feed has, ending a while before `now`, on the
    /// `read`th time it is asked for.
    func feed(after cursor: String?, read: Int, at now: Date) -> FeedPage {
      switch self {
      case .feedGrows:
        FeedPage(
          posts: Self.newer(3 * (read - 1), now) + Self.latest(now) + Self.older(now), next: nil,
          following: 3
        )
      case .callFirst, .feedDrops, .feedFull, .feedNoMore, .feedNoMoreLate, .feedRunGone:
        if cursor == nil {
          FeedPage(posts: Self.latest(now), next: Self.secondPage, following: 3)
        } else {
          FeedPage(posts: Self.older(now), next: nil, following: 3)
        }
      case .feedLong:
        FeedPage(posts: Self.latest(now) + Self.earlier(now), next: Self.secondPage, following: 3)
      case .feedQuiet: FeedPage(posts: [], next: nil, following: 2)
      default: FeedPage(posts: [], next: nil, following: 0)
      }
    }

    /// A run with everything its page can have, or the runner's own with no
    /// verdict yet.
    func entry(_ id: String, at now: Date) throws -> Entry {
      let post = id == "3" ? Self.unjudged(now) : (Self.latest(now) + Self.older(now)).first { $0.id == id }
      guard let post, self != .feedRunGone else {
        throw APIFailure(
          status: 404, contentType: "application/problem+json",
          body: Data(#"{"code":"NOT_FOUND","status":404,"title":"No"}"#.utf8)
        )
      }
      return Entry(
        post: post, duration: RunDuration(seconds: 4212), isJudged: !post.isOwn,
        tags: post.isOwn ? [] : [.coldFirstMile, .sleevesDamp, .windCutThrough],
        pieces: Self.worn
      )
    }

    private static func unjudged(_ now: Date) -> Post {
      post(
        "3", by: "stub", hoursBefore: 50, now, miles: 3.1, weather(-4, -1, "Snow"), isOwn: true,
        isUnderReview: true
      )
    }

    private static let worn = [
      WornPiece(
        id: "1", name: "Rover Half-zip", brand: "Janji", kind: "Half-zip", flag: .tooMuch,
        shop: ShopSite("https://www.janji.com/rover")
      ),
      WornPiece(id: "2", name: "L/S crew", brand: nil, kind: nil, flag: nil),
      WornPiece(id: "3", name: "Pegasus 41", brand: "Nike", kind: "Shoes", flag: nil)
    ]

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

    /// The last of them first.
    private static func newer(_ count: Int, _ now: Date) -> [Post] {
      (0 ..< count).reversed().map { place in
        post("new\(place)", by: "new_\(place)", hoursBefore: 1, now, miles: 4)
      }
    }

    /// Eighteen runs whose cards differ in height.
    private static func earlier(_ now: Date) -> [Post] {
      (3 ... 20).map { place in
        post(
          "p\(place)", by: "r\(place)_run", hoursBefore: 26 + Double(place), now, miles: Double(place),
          place.isMultiple(of: 2) ? weather(5, 9, "Clear") : nil,
          place.isMultiple(of: 4) ? .dialed : nil, photos: place.isMultiple(of: 3) ? ["a"] : [],
          device: place.isMultiple(of: 5) ? "Garmin Forerunner 265" : nil
        )
      }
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
