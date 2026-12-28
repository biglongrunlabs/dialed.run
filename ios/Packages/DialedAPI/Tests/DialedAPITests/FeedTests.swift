@testable import DialedAPI
import DialedDomain
import DialedPlatform
import DialedTestSupport
import Foundation
import HTTPTypes
import Testing

struct FeedTests {
  private let server = StubServer()

  private func client() async throws -> DialedClient {
    let sessions = SessionStore(keychain: MemoryKeychain())
    try await sessions.signIn(#require(SessionToken("bearer")))
    return try DialedClient(
      server: #require(URL(string: "https://api.test")), sessions: sessions, transport: server
    )
  }

  /// A page of one post: `more` is laid over a run with nothing known about it.
  private func page(_ more: [String: Any] = [:], next: String? = nil) throws -> StubServer.Answer {
    var post: [String: Any] = [
      "id": "K1", "runId": "R1", "runner": ["id": "U1"], "own": false,
      "createdAt": "2026-12-22T14:00:00.000Z", "startedAt": "2026-12-22T12:04:00.000Z",
      "distanceM": 13035.5, "durationS": 3821, "indoor": true, "tags": [], "photos": [],
      "usefulCount": 0, "markedUseful": false, "underReview": false, "pieceNames": []
    ]
    post.merge(more) { _, new in new }
    var page: [String: Any] = ["data": [post], "following": 3]
    page["next"] = next
    return try .init(
      body: String(bytes: JSONSerialization.data(withJSONObject: page), encoding: .utf8)
    )
  }

  @Test func `a bare post has only what the server knows`() async throws {
    server.answer = try page()
    let expected = Post(
      id: "K1", handle: nil, isOwn: false,
      day: RunDay(
        startedAt: Date(timeIntervalSince1970: 1_797_941_040), observedZone: nil, runnerZone: nil
      ),
      distance: Distance(metres: 13035.5), isIndoor: true, device: nil, conditions: nil,
      verdict: nil, photos: [], isUnderReview: false
    )
    #expect(
      try await client().feed(after: nil) == FeedPage(posts: [expected], next: nil, following: 3)
    )
    #expect(server.requests.map(\.path) == ["/v1/feed"])
  }

  @Test func `a full post has everything`() async throws {
    server.answer = try page([
      "runner": ["id": "U1", "handle": "dana_k"], "own": true, "indoor": false,
      "timeZone": "America/Chicago", "device": "Garmin Forerunner", "verdict": "dialed",
      "photos": ["/v1/kits/K1/photos/P1", "/v1/kits/K1/photos/P2"], "underReview": true,
      "conditions": weather(source: "visualcrossing")
    ], next: "older")
    let page = try await client().feed(after: "a cursor")
    let post = try #require(page.posts.first)
    #expect(page.next == "older")
    #expect(post.handle == "dana_k")
    #expect(post.isOwn)
    #expect(!post.isIndoor)
    #expect(post.day.zone.identifier == "America/Chicago")
    #expect(post.device == "Garmin Forerunner")
    #expect(post.photos == ["P1", "P2"])
    #expect(post.isUnderReview)
    let range = TemperatureRange(low: Temperature(celsius: 3), high: Temperature(celsius: 8))
    #expect(post.conditions == .init(range: range, sky: "Light rain", isProviders: true))
    #expect(server.requests.map(\.path) == ["/v1/feed?cursor=a%20cursor"])
  }

  @Test(arguments: ["manual", "a new source"])
  func `only Visual Crossing's weather is a provider's`(source: String) async throws {
    server.answer = try page(["conditions": weather(source: source)])
    #expect(try await client().feed(after: nil).posts.first?.conditions?.isProviders == false)
  }

  @Test(arguments: [
    ("way_cold", Verdict.wayCold), ("a_bit_cold", .bitCold), ("dialed", .dialed),
    ("a_bit_warm", .bitWarm), ("way_warm", .wayWarm), ("a new verdict", nil)
  ])
  func `a verdict is the app's, or none`(sent: String, verdict: Verdict?) async throws {
    server.answer = try page(["verdict": sent])
    #expect(try await client().feed(after: nil).posts.first?.verdict == verdict)
  }

  @Test func `a kit's photo is its bytes`() async throws {
    server.answer = .init(type: "image/jpeg", body: "bytes")
    #expect(try await client().kitPhoto("P1", of: "K1") == Data("bytes".utf8))
    #expect(server.requests.map(\.path) == ["/v1/kits/K1/photos/P1"])
  }

  private func weather(source: String) -> [String: Any] {
    [
      "tempC": 5, "feelsLikeC": 2, "precipMm": 0.4, "windKph": 9, "condition": "Light rain",
      "source": source,
      "span": ["minTempC": 3, "maxTempC": 8, "minFeelsLikeC": 1, "maxFeelsLikeC": 6]
    ]
  }
}
