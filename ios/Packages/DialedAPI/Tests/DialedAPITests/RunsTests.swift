@testable import DialedAPI
import DialedDomain
import DialedPlatform
import DialedTestSupport
import Foundation
import HTTPTypes
import Testing

struct RunsTests {
  private static let ended = Date(timeIntervalSince1970: 1_766_325_600)

  private let server = StubServer()
  private let id: RunID

  init() throws {
    id = try #require(RunID("01KD0000000000000000000000"))
  }

  private func client(answering body: [String: Any], status: Int = 200) async throws -> DialedClient {
    let isRefusal = status >= 400
    server.answer = try .init(
      status: status, type: isRefusal ? "application/problem+json" : "application/json",
      body: String(bytes: JSONSerialization.data(withJSONObject: body), encoding: .utf8),
      headers: isRefusal ? ["Retry-After": "60"] : ["Location": "/v1/runs/R1"]
    )
    let sessions = SessionStore(keychain: MemoryKeychain())
    try await sessions.signIn(#require(SessionToken("bearer")))
    return try DialedClient(
      server: #require(URL(string: "https://api.test")), sessions: sessions, transport: server
    )
  }

  private func refusing(_ code: String, limit: Int? = nil, status: Int) async throws -> DialedClient {
    var problem: [String: Any] = ["title": "No.", "status": status, "code": code]
    problem["limit"] = limit
    return try await client(answering: problem, status: status)
  }

  private func payload(isWhole: Bool = true) throws -> HealthRunPayload {
    let record = try WorkoutRecord(
      id: #require(UUID(uuidString: "00000000-0000-4000-8000-000000000007")), kind: .running,
      start: Self.ended - 3600, end: Self.ended, distance: nil,
      setting: isWhole ? .outdoors : .unknown, effort: isWhole ? 6 : nil,
      startPoint: isWhole ? StartPoint(latitude: 41.88, longitude: -87.63) : nil
    )
    let candidate = try WorkoutCandidate(record, now: Self.ended, known: [])
    return HealthRunPayload(candidate, distance: Distance(metres: 9978.4))
  }

  private func sent() throws -> NSDictionary {
    let body = try JSONSerialization.jsonObject(with: #require(server.bodies.last))
    return try #require(body as? NSDictionary)
  }

  // MARK: Sending one

  @Test func `a run is sent whole, under its own id`() async throws {
    let client = try await client(answering: created(id.text), status: 201)
    #expect(try await client.createRun(payload(), id: id) == id)
    let request = try #require(server.requests.first)
    #expect(request.method == .post)
    #expect(request.path == "/v1/runs/health")
    #expect(try request.headerFields[#require(HTTPField.Name("Idempotency-Key"))] == id.text)
    #expect(try sent() == [
      "startedAt": "2025-12-21T13:00:00.000Z", "durationS": 3600, "distanceM": 9978.4,
      "indoor": false, "rpe": 6, "lat": 41.88, "lng": -87.63,
      "externalId": "00000000-0000-4000-8000-000000000007"
    ])
  }

  @Test func `what Health did not say is not sent`() async throws {
    let client = try await client(answering: created(id.text), status: 201)
    _ = try await client.createRun(payload(isWhole: false), id: id)
    #expect(try sent() == [
      "startedAt": "2025-12-21T13:00:00.000Z", "durationS": 3600, "distanceM": 9978.4,
      "externalId": "00000000-0000-4000-8000-000000000007"
    ])
  }

  @Test func `a run already there answers the id it has`() async throws {
    let other = "01KC0000000000000000000000"
    let client = try await client(answering: created(other, isThere: true), status: 201)
    #expect(try await client.createRun(payload(), id: id).text == other)
  }

  @Test func `an id that is not one is an answer this build cannot read`() async throws {
    let client = try await client(answering: created("R1"), status: 201)
    await #expect(throws: APIFailure.unreadable(status: 201)) {
      try await client.createRun(payload(), id: id)
    }
  }

  @Test func `a run the server will never take is a conflict`() async throws {
    let client = try await refusing("CONFLICT", status: 409)
    await #expect(throws: RunRefusal.conflict) { try await client.createRun(payload(), id: id) }
  }

  @Test func `the day's limit says how many`() async throws {
    let client = try await refusing("DAILY_LIMIT", limit: 25, status: 429)
    await #expect(throws: RunRefusal.dailyLimit(25)) {
      try await client.createRun(payload(), id: id)
    }
  }

  @Test(arguments: [
    ("DAILY_LIMIT", ProblemCode.dailyLimit, 429, nil), ("RATE_LIMITED", .rateLimited, 429, 25),
    ("TERMS_NOT_ACCEPTED", .termsNotAccepted, 403, nil)
  ])
  func `any other refusal is thrown as it came`(
    word: String, code: ProblemCode, status: Int, limit: Int?
  ) async throws {
    let client = try await refusing(word, limit: limit, status: status)
    let failure = await #expect(throws: APIFailure.self) {
      try await client.createRun(payload(), id: id)
    }
    guard case let .refused(problem) = failure else {
      Issue.record("not refused: \(String(describing: failure))")
      return
    }
    #expect(problem.code == code)
  }

  @Test func `with no signal the run is not sent`() async throws {
    let client = try await client(answering: [:])
    server.answer = nil
    await #expect(throws: APIFailure.unreachable) {
      try await client.createRun(payload(), id: id)
    }
  }

  // MARK: What became of one

  @Test func `a run with nothing on it yet`() async throws {
    let client = try await client(answering: ["data": run()])
    let expected = ServerRun(distance: .init(metres: 9978), kitID: nil, hasVerdict: false)
    #expect(try await client.run(id) == expected)
    #expect(server.requests.map(\.path) == ["/v1/runs/\(id.text)"])
  }

  @Test(arguments: ["dialed", "a_new_one"])
  func `a run with its kit and any verdict`(verdict: String) async throws {
    let client = try await client(answering: ["data": run(["kitId": "K1", "verdict": verdict])])
    let expected = ServerRun(distance: .init(metres: 9978), kitID: "K1", hasVerdict: true)
    #expect(try await client.run(id) == expected)
  }

  @Test func `a run deleted on the web is not there`() async throws {
    let client = try await refusing("NOT_FOUND", status: 404)
    #expect(try await client.run(id) == nil)
  }

  @Test func `another refusal does not say the run is gone`() async throws {
    let client = try await refusing("AUTH_REQUIRED", status: 401)
    let failure = await #expect(throws: APIFailure.self) { try await client.run(id) }
    #expect(failure?.endsSession == true)
  }

  // MARK: The recent ones

  @Test func `the runner's own runs in the feed, and nobody else's`() async throws {
    let client = try await client(answering: [
      "data": [
        post("2025-12-21T13:00:00.000Z", seconds: 3600, isOwn: true),
        post("2025-12-21T12:00:00.000Z", seconds: 1800, isOwn: false)
      ],
      "following": 1
    ])
    #expect(try await client.recentRuns() == [
      RunInterval(start: Self.ended - 3600, duration: RunDuration(seconds: 3600))
    ])
    #expect(server.requests.map(\.path) == ["/v1/feed"])
  }

  // MARK: What is answered

  private func created(_ id: String, isThere: Bool = false) -> [String: Any] {
    ["data": ["runId": id, "deduplicated": isThere, "weatherStatus": "pending"]]
  }

  private func run(_ more: [String: Any] = [:]) -> [String: Any] {
    let run: [String: Any] = [
      "id": id.text, "source": "health", "startedAt": "2025-12-21T07:00:00-06:00",
      "durationS": 3600, "distanceM": 9978, "indoor": false, "weatherStatus": "pending",
      "canSetConditions": false, "hasPlace": true
    ]
    return run.merging(more) { _, new in new }
  }

  private func post(_ start: String, seconds: Int, isOwn: Bool) -> [String: Any] {
    [
      "id": "K1", "runId": "R1", "runner": ["id": "U1"], "own": isOwn,
      "createdAt": "2025-12-21T14:00:00.000Z", "startedAt": start, "distanceM": 9978,
      "durationS": seconds, "indoor": false, "tags": [], "photos": [], "usefulCount": 0,
      "markedUseful": false, "underReview": false, "pieceNames": []
    ]
  }
}
