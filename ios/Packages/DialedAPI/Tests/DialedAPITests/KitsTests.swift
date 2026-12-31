@testable import DialedAPI
import DialedDomain
import DialedPlatform
import DialedTestSupport
import Foundation
import HTTPTypes
import Testing

struct KitsTests {
  private let conditions: [String: Any] = [
    "tempC": 5, "feelsLikeC": 3, "precipMm": 1.2, "windKph": 9, "condition": "Rain",
    "source": "visualcrossing",
    "span": ["minTempC": 4, "maxTempC": 7, "minFeelsLikeC": -1, "maxFeelsLikeC": 6]
  ]
  private static let read = RunConditions(
    temperature: .init(celsius: 5), feelsLike: .init(celsius: 3), sky: .damp,
    coldest: .init(celsius: -1), warmest: .init(celsius: 6), isProviders: true
  )

  private let server = StubServer()

  private func client(answering data: [String: Any], status: Int = 200) async throws -> DialedClient {
    let body = try JSONSerialization.data(withJSONObject: data)
    server.answer = .init(
      status: status, body: String(bytes: body, encoding: .utf8), headers: ["Location": "/v1/kits/K1"]
    )
    let sessions = SessionStore(keychain: MemoryKeychain())
    try await sessions.signIn(#require(SessionToken("bearer")))
    return try DialedClient(
      server: #require(URL(string: "https://api.test")), sessions: sessions, transport: server
    )
  }

  // MARK: The kit screen

  @Test func `the closet against a run`() async throws {
    let piece: [String: Any] = [
      "id": "P1", "name": "Rover", "brand": "Janji", "category": "top", "layer": "mid",
      "kind": "Half-zip", "matches": true, "untested": false,
      "photo": ["thumb": path("thumb"), "card": path("card"), "full": path("full")]
    ]
    let plain: [String: Any] = [
      "id": "P2", "name": "Tee", "brand": NSNull(), "category": "top", "layer": NSNull(),
      "kind": "Tee", "matches": false, "untested": false
    ]
    let client = try await client(answering: ["data": [
      "distanceM": 9978, "conditions": conditions, "weatherPending": false, "kitId": "K1",
      "visibility": "public",
      "groups": [["group": "tops", "matchCount": 1, "hiddenCount": 1, "pieces": [piece, plain]]]
    ]])
    let options = try await client.kitOptions(for: "R1")
    #expect(options == KitOptions(
      distance: .init(metres: 9978), conditions: Self.read, isWeatherPending: false, kitID: "K1",
      audience: .world,
      groups: [KitGroup(name: "tops", pieces: [
        KitOption(
          id: "P1", name: "Rover", brand: "Janji", kind: "Half-zip", isMatch: true,
          photo: .init(version: "v2")
        ),
        KitOption(id: "P2", name: "Tee", brand: nil, kind: "Tee", isMatch: false, photo: nil)
      ])]
    ))
    #expect(options.groups.first?.pieces.map(\.label) == ["Janji Rover", "Tee"])
    #expect(server.requests.map(\.path) == ["/v1/runs/R1/kit-options"])
  }

  @Test func `a run whose weather is on its way`() async throws {
    let client = try await client(answering: [
      "data": [
        "distanceM": 5000, "weatherPending": true, "visibility": "a-new-one", "groups": []
      ]
    ])
    #expect(try await client.kitOptions(for: "R1") == KitOptions(
      distance: .init(metres: 5000), conditions: nil, isWeatherPending: true, kitID: nil,
      audience: .private, groups: []
    ))
  }

  @Test func `conditions the runner set are not the provider's`() async throws {
    let set = conditions.merging(["source": "manual"]) { _, new in new }
    let client = try await client(answering: [
      "data": [
        "distanceM": 5000, "conditions": set, "weatherPending": false, "visibility": "shared",
        "groups": []
      ]
    ])
    #expect(try await client.kitOptions(for: "R1").conditions?.isProviders == false)
  }

  @Test func `the kit worn nearest a run`() async throws {
    let client = try await client(answering: ["data": ["kit": [
      "id": "K9", "pieceIds": ["P1", "P2"], "startedAt": "2026-08-14T06:04:00-05:00",
      "timeZone": "America/Chicago", "conditions": conditions, "feelsLikeDeltaC": 0.4
    ]]])
    let kit = try await client.suggestedKit(for: "R1")
    #expect(kit?.pieceIDs == ["P1", "P2"])
    #expect(kit?.day.label == "Fri Aug 14")
    #expect(kit?.conditions == Self.read)
    #expect(server.requests.map(\.path) == ["/v1/runs/R1/suggested-kit"])
  }

  @Test func `no kit is near`() async throws {
    let client = try await client(answering: ["data": [:]])
    #expect(try await client.suggestedKit(for: "R1") == nil)
  }

  @Test func `a kit is attached under its key`() async throws {
    let client = try await client(answering: ["data": ["id": "K1"]], status: 201)
    let kit = KitToSend(pieceIDs: ["P2", "P1"], audience: .private)
    #expect(try await client.attachKit(kit, to: "R1", key: "one-tap") == "K1")
    let request = try #require(server.requests.first)
    #expect(request.path == "/v1/kits")
    #expect(try request.headerFields[#require(HTTPField.Name("Idempotency-Key"))] == "one-tap")
    #expect(try sent() as NSDictionary == [
      "runId": "R1", "pieceIds": ["P2", "P1"], "visibility": "private"
    ])
  }

  @Test func `a kit is changed from the revision that was read`() async throws {
    let client = try await client(answering: ["data": ["id": "K1"]])
    let kit = KitToSend(pieceIDs: ["P2", "P3"], audience: .world)
    try await client.changeKit("K1", to: kit, revision: 4)
    let request = try #require(server.requests.first)
    #expect(request.method == .put)
    #expect(request.path == "/v1/kits/K1/pieces")
    #expect(try sent() as NSDictionary == [
      "pieceIds": ["P2", "P3"], "visibility": "public", "revision": 4
    ])
  }

  // MARK: The verdict screen

  @Test func `a kit with everything on it`() async throws {
    let client = try await client(answering: ["data": kit([
      "conditions": conditions, "timeZone": "America/Chicago", "verdict": "a_bit_cold",
      "tags": ["hands_cold", "a_new_tag"], "visibility": "public",
      "effort": ["chosen": "steady", "watchRpe": 6], "revision": 4,
      "pieces": [
        ["id": "P1", "name": "Rover", "category": "top", "layer": "mid", "flag": "not_enough"],
        ["id": "P2", "name": "Pegasus", "category": "shoes"]
      ]
    ])])
    let kit = try await client.kit("K1")
    #expect(kit == Kit(
      id: "K1", day: kit.day, distance: .init(metres: 9978), conditions: Self.read,
      pieces: [
        KitPiece(id: "P1", name: "Rover", category: "top", layer: "mid"),
        KitPiece(id: "P2", name: "Pegasus", category: "shoes", layer: nil)
      ],
      answer: KitAnswer(
        verdict: .bitCold, tags: [.handsCold], flags: ["P1": .notEnough], effort: .steady,
        audience: .world
      ),
      watchRating: 6, revision: 4
    ))
    #expect("\(kit.day.label) \(kit.day.clock)" == "Sat Aug 29 6:04 AM")
    #expect(server.requests.map(\.path) == ["/v1/kits/K1"])
  }

  @Test func `a kit with nothing said of it yet`() async throws {
    let kit = try await client(answering: ["data": kit()]).kit("K1")
    #expect(kit.answer == KitAnswer(audience: .runners))
    #expect(kit.conditions == nil)
    #expect(kit.watchRating == nil)
    #expect(kit.revision == 0)
    #expect(kit.day.zone == .gmt)
  }

  @Test(arguments: [
    ("private", WritableAudience.private), ("shared", .runners), ("public", .world),
    ("a-new-one", .private)
  ])
  func `who sees it`(sent: String, audience: WritableAudience) async throws {
    let kit = try await client(answering: ["data": kit(["visibility": sent])]).kit("K1")
    #expect(kit.answer.audience == audience)
  }

  @Test(arguments: zip(
    Verdict.allCases, ["way_cold", "a_bit_cold", "dialed", "a_bit_warm", "way_warm"]
  ))
  func `each verdict in the server's word`(verdict: Verdict, word: String) async throws {
    let client = try await client(answering: ["data": ["id": "K1"]])
    try await client.submitVerdict(answer(verdict), on: "K1")
    #expect(try sent()["verdict"] as? String == word)
    let read = try await self.client(answering: ["data": kit(["verdict": word])]).kit("K1")
    #expect(read.answer.verdict == verdict)
  }

  @Test(arguments: [
    (WritableAudience.private, "private"), (.runners, "shared"), (.world, "public")
  ])
  func `each audience in the server's word`(audience: WritableAudience, word: String) async throws {
    let client = try await client(answering: ["data": ["id": "K1"]])
    try await client.submitVerdict(answer(.dialed, audience: audience), on: "K1")
    #expect(try sent()["visibility"] as? String == word)
  }

  @Test func `the whole answer is sent`() async throws {
    let client = try await client(answering: ["data": ["id": "K1"]])
    let verdict = VerdictToSend(
      verdict: .bitWarm, audience: .runners, tags: [.handsSweaty, .chafed],
      flags: [.init(pieceID: "P1", flag: .tooMuch), .init(pieceID: "P2", flag: nil)],
      effort: .race, revision: 7
    )
    try await client.submitVerdict(verdict, on: "K1")
    #expect(server.requests.map(\.path) == ["/v1/kits/K1/verdict"])
    #expect(try sent() as NSDictionary == [
      "verdict": "a_bit_warm", "visibility": "shared", "tags": ["chafed", "hands_sweaty"],
      "flags": [["pieceId": "P1", "flag": "too_much"], ["pieceId": "P2"]], "effort": "race",
      "revision": 7
    ])
  }

  @Test func `an effort nobody picked is not sent`() async throws {
    let client = try await client(answering: ["data": ["id": "K1"]])
    try await client.submitVerdict(answer(.dialed), on: "K1")
    #expect(try sent()["effort"] == nil)
  }

  // MARK: What is sent and answered

  private func answer(_ verdict: Verdict, audience: WritableAudience = .private) -> VerdictToSend {
    VerdictToSend(
      verdict: verdict, audience: audience, tags: [], flags: [], effort: nil, revision: 0
    )
  }

  private func sent() throws -> [String: Any] {
    let body = try JSONSerialization.jsonObject(with: #require(server.bodies.last))
    return try #require(body as? [String: Any])
  }

  private func path(_ size: String) -> String {
    "/v1/closet/pieces/P1/photos/\(size)?v=v2"
  }

  private func kit(_ more: [String: Any] = [:]) -> [String: Any] {
    let kit: [String: Any] = [
      "id": "K1", "runId": "R1", "runner": ["id": "U1"], "own": true,
      "createdAt": "2026-08-29T12:00:00.000Z", "startedAt": "2026-08-29T06:04:00-05:00",
      "distanceM": 9978, "durationS": 2892, "indoor": false, "tags": [], "photos": [],
      "usefulCount": 0, "markedUseful": false, "underReview": false, "visibility": "shared",
      "pieces": []
    ]
    return kit.merging(more) { _, new in new }
  }
}

extension KitsTests {
  // MARK: The band

  @Test func `how a kit has done in a band`() async throws {
    let client = try await client(answering: ["data": [
      "pieces": [["pieceId": "P1", "total": 9, "dialed": 6, "colder": 1, "warmer": 2]],
      "tags": [["tag": "chafed", "uses": 3], ["tag": "a_new_tag", "uses": 5]]
    ]])
    #expect(try await client.record(of: "K1", in: Self.read.band) == BandRecord(
      pieces: ["P1": .init(runs: 9, dialed: 6, colder: 1, warmer: 2)], tags: [.chafed: 3]
    ))
    #expect(server.requests.map(\.path) == ["/v1/kits/K1/signals?bandFloorC=0.0"])
  }

  @Test func `the verdicts in a band`() async throws {
    let client = try await client(answering: ["data": [
      ["verdict": "way_cold", "count": 2], ["verdict": "dialed", "count": 7],
      ["verdict": "a_new_one", "count": 1]
    ]])
    let counts = try await client.verdicts(in: Self.read.band, except: "K1")
    #expect(counts == [.wayCold: 2, .dialed: 7])
    #expect(server.requests.map(\.path) == ["/v1/band-verdicts?bandFloorC=0.0&excludeKitId=K1"])
  }

  @Test func `a row said twice is read as its last`() async throws {
    let worn: (Int) -> [String: Any] = {
      ["pieceId": "P1", "total": $0, "dialed": 0, "colder": 0, "warmer": 0]
    }
    let record = try await client(answering: ["data": [
      "pieces": [worn(1), worn(2)],
      "tags": [["tag": "chafed", "uses": 1], ["tag": "chafed", "uses": 2]]
    ]]).record(of: "K1", in: Self.read.band)
    #expect(record.pieces["P1"]?.runs == 2)
    #expect(record.tags == [.chafed: 2])

    let counts = try await client(answering: ["data": [
      ["verdict": "dialed", "count": 1], ["verdict": "dialed", "count": 2]
    ]]).verdicts(in: Self.read.band, except: "K1")
    #expect(counts == [.dialed: 2])

    let flagged: (String) -> [String: Any] = {
      ["id": "P1", "name": "Rover", "category": "top", "flag": $0]
    }
    let read = try await client(answering: ["data": kit([
      "pieces": [flagged("too_much"), flagged("not_enough")]
    ])]).kit("K1")
    #expect(read.answer.flags == ["P1": .notEnough])
  }

  @Test func `how often a piece is worn in a band`() async throws {
    let client = try await client(answering: ["data": ["worn": 8, "total": 9]])
    #expect(try await client.wear(of: "P1", in: Self.read.band) == BandWear(worn: 8, total: 9))
    #expect(server.requests.map(\.path) == ["/v1/closet/pieces/P1/wear?bandFloorC=0.0"])
  }

  @Test(arguments: [true, false])
  func `whether runs count in the totals`(isCounted: Bool) async throws {
    let client = try await client(answering: ["countInTotals": isCounted, "revision": 2])
    #expect(try await client.countsInTotals() == isCounted)
    #expect(server.requests.map(\.path) == ["/v1/account/totals"])
  }
}
