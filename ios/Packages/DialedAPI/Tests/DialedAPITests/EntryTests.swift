@testable import DialedAPI
import DialedDomain
import DialedPlatform
import DialedTestSupport
import Foundation
import HTTPTypes
import Testing

struct EntryTests {
  private let server = StubServer()

  /// Reads a run with nothing known about it, and `more` laid over that.
  private func read(_ more: [String: Any] = [:]) async throws -> Entry {
    var kit: [String: Any] = [
      "id": "K1", "runId": "R1", "runner": ["id": "U1"], "own": false,
      "createdAt": "2026-12-22T14:00:00.000Z", "startedAt": "2026-12-22T06:04:00-06:00",
      "distanceM": 13035.5, "durationS": 3821, "indoor": true, "tags": [], "photos": [],
      "usefulCount": 0, "markedUseful": false, "underReview": false, "visibility": "shared",
      "pieces": []
    ]
    kit.merge(more) { _, new in new }
    server.answer = try .init(
      body: String(bytes: JSONSerialization.data(withJSONObject: ["data": kit]), encoding: .utf8)
    )
    let sessions = SessionStore(keychain: MemoryKeychain())
    try await sessions.signIn(#require(SessionToken("bearer")))
    return try await DialedClient(
      server: #require(URL(string: "https://api.test")), sessions: sessions, transport: server
    ).entry("K1")
  }

  @Test func `a bare run has only what the server knows`() async throws {
    let expected = Entry(
      post: Post(
        id: "K1", handle: nil, isOwn: false,
        day: RunDay(
          startedAt: Date(timeIntervalSince1970: 1_797_941_040), observedZone: nil, runnerZone: nil
        ),
        distance: Distance(metres: 13035.5), isIndoor: true, device: nil, conditions: nil,
        verdict: nil, photos: [], isUnderReview: false
      ),
      duration: RunDuration(seconds: 3821), isJudged: false, tags: [], pieces: []
    )
    #expect(try await read() == expected)
    #expect(server.requests.map(\.path) == ["/v1/kits/K1"])
  }

  @Test func `a full run has its kit, its photos and its weather`() async throws {
    let entry = try await read([
      "runner": ["id": "U1", "handle": "dana_k"], "own": true, "indoor": false,
      "timeZone": "America/Chicago", "device": "Garmin Forerunner", "verdict": "a_bit_warm",
      "photos": ["/v1/kits/K1/photos/P1"], "underReview": true,
      "conditions": [
        "tempC": 5, "feelsLikeC": 2, "precipMm": 0.4, "windKph": 9, "condition": "Light rain",
        "source": "visualcrossing",
        "span": ["minTempC": 3, "maxTempC": 8, "minFeelsLikeC": 1, "maxFeelsLikeC": 6]
      ],
      "pieces": [
        [
          "id": "G1", "name": "Rover Half-zip", "brand": "Janji", "category": "top",
          "kind": "Half-zip", "flag": "too_much", "url": "https://www.janji.com/rover"
        ],
        ["id": "G2", "name": "L/S crew", "category": "top"]
      ]
    ])
    #expect(entry.post.handle == "dana_k")
    #expect(entry.post.isOwn)
    #expect(!entry.post.isIndoor)
    #expect(entry.post.day.zone.identifier == "America/Chicago")
    #expect(entry.post.device == "Garmin Forerunner")
    #expect(entry.post.verdict == .bitWarm)
    #expect(entry.isJudged)
    #expect(entry.post.photos == ["P1"])
    #expect(entry.post.isUnderReview)
    let range = TemperatureRange(low: Temperature(celsius: 3), high: Temperature(celsius: 8))
    #expect(entry.post.conditions == .init(range: range, sky: "Light rain", isProviders: true))
    #expect(entry.pieces == [
      WornPiece(
        id: "G1", name: "Rover Half-zip", brand: "Janji", kind: "Half-zip", flag: .tooMuch,
        shop: ShopSite("https://www.janji.com/rover")
      ),
      WornPiece(id: "G2", name: "L/S crew", brand: nil, kind: nil, flag: nil)
    ])
  }

  @Test func `a verdict this build does not know is still a verdict`() async throws {
    let entry = try await read(["verdict": "a new verdict"])
    #expect(entry.post.verdict == nil)
    #expect(entry.isJudged)
  }

  @Test func `every tag is read, and an unknown one is left out`() async throws {
    let known = EntryTag.allCases
    let entry = try await read(["tags": known.map(\.rawValue) + ["a new tag"]])
    #expect(entry.tags == known)
  }

  @Test(arguments: [
    ("too_much", WornPiece.Flag.tooMuch), ("not_enough", .notEnough), ("a new flag", nil)
  ])
  func `a flag is the app's, or none`(sent: String, flag: WornPiece.Flag?) async throws {
    let piece = ["id": "G1", "name": "Crew", "category": "top", "flag": sent]
    #expect(try await read(["pieces": [piece]]).pieces.first?.flag == flag)
  }
}
