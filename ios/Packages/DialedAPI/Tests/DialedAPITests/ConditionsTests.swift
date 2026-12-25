@testable import DialedAPI
import DialedDomain
import DialedPlatform
import DialedTestSupport
import Foundation
import HTTPTypes
import Testing

struct ConditionsTests {
  private let server = StubServer()

  private func client() async throws -> DialedClient {
    let sessions = SessionStore(keychain: MemoryKeychain())
    try await sessions.signIn(#require(SessionToken("bearer")))
    return try DialedClient(
      server: #require(URL(string: "https://api.test")), sessions: sessions, transport: server
    )
  }

  private func answer(_ data: [String: Any]) throws {
    let body = try JSONSerialization.data(withJSONObject: ["data": data])
    server.answer = .init(body: String(bytes: body, encoding: .utf8))
  }

  private func sent(_ more: [String: Any] = [:]) -> [String: Any] {
    let known: [String: Any] = [
      "feelsLikeC": 6.5, "minFeelsLikeC": 5, "maxFeelsLikeC": 8.5, "precip": "damp", "windowDays": 3
    ]
    return known.merging(more) { $1 }
  }

  private func row(_ group: String, _ share: String) -> [String: Any] {
    ["group": group, "runners": 5, "share": share]
  }

  private var now: WornNow {
    WornNow(
      feels: Temperature(celsius: 6.5),
      range: TemperatureRange(low: Temperature(celsius: 5), high: Temperature(celsius: 8.5)),
      precipitation: .damp, days: 3, matched: nil
    )
  }

  @Test func `a runner's place is their profile's`() async throws {
    try answer(["place": ["lat": 44.977753, "lng": -93.265011], "city": "Minneapolis"])
    let place = try await client().feedPlace()
    #expect(place == FeedPlace(spot: Spot(latitude: 44.98, longitude: -93.27), city: "Minneapolis"))
    #expect(server.requests.map(\.path) == ["/v1/feed/place"])
    try answer([:])
    #expect(try await client().feedPlace() == FeedPlace(spot: nil, city: nil))
  }

  /// The one test that holds what leaves the phone to two decimals (#1975).
  @Test func `a place is asked about to two decimals, however fine it was`() async throws {
    try answer([:])
    let spot = Spot(latitude: 44.977753, longitude: -93.265011)
    #expect(try await client().wornNow(at: spot) == nil)
    #expect(server.requests.map(\.path) == ["/v1/feed/conditions?lat=44.98&lng=-93.27"])
  }

  @Test func `too few runners is the weather with no match`() async throws {
    try answer(["conditions": sent()])
    #expect(try await client().wornNow(at: Spot(latitude: 1, longitude: 2)) == now)
  }

  @Test func `a match has what they wore, but for what this build does not know`() async throws {
    let matched: [String: Any] = [
      "runners": 6, "summary": "All got it right in tee.",
      "groups": [row("tops", "all"), row("capes", "most"), row("hands_head", "few"), row("shoes", "some")]
    ]
    try answer(["conditions": sent(["matched": matched, "precip": "hail"])])
    let worn = try #require(try await client().wornNow(at: Spot(latitude: 1, longitude: 2)))
    #expect(worn.precipitation == nil)
    #expect(worn.matched == .init(
      runners: 6,
      groups: [
        WornGroup(name: .closetGroup(.tops), runners: 5, share: .all),
        WornGroup(name: .closetGroup(.shoes), runners: 5, share: .some)
      ],
      summary: "All got it right in tee."
    ))
  }

  @Test func `the feed's line is the saved place's, and only its count`() async throws {
    let matched: [String: Any] = ["runners": 6, "groups": [row("tops", "all")]]
    try answer(["conditions": sent(["matched": matched])])
    let worn = try await client().savedWornNow()
    #expect(worn?.matched == .init(runners: 6, groups: [], summary: nil))
    #expect(server.requests.map(\.path) == ["/v1/feed/conditions/saved"])
    try answer(["conditions": sent()])
    #expect(try await client().savedWornNow() == now)
    try answer([:])
    #expect(try await client().savedWornNow() == nil)
  }
}
