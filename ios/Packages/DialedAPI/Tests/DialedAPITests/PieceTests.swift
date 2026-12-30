@testable import DialedAPI
import DialedDomain
import DialedPlatform
import DialedTestSupport
import Foundation
import HTTPTypes
import Testing

struct PieceTests {
  private let server = StubServer()

  /// The piece the server answers with: `more` is laid over one with nothing
  /// known about it.
  private func piece(_ more: [String: Any] = [:]) async throws -> PieceDetail {
    var piece: [String: Any] = [
      "id": "P1", "name": "Tee", "category": "top", "group": "tops", "generic": true,
      "retired": false, "addedAt": "2026-12-01T12:00:00.000Z", "stated": [String: Any](),
      "effective": [String: Any](), "link": [String: Any](), "pairs": [Any]()
    ]
    for key in [
      "brand", "type", "retiredAt", "layer", "size", "color", "colorName", "colorHex",
      "visibility", "gender"
    ] {
      piece[key] = NSNull()
    }
    piece.merge(more) { _, new in new }
    let page = try JSONSerialization.data(withJSONObject: ["data": piece])
    server.answer = .init(body: String(bytes: page, encoding: .utf8))
    return try await client().piece("P1")
  }

  private func client() async throws -> DialedClient {
    let sessions = SessionStore(keychain: MemoryKeychain())
    try await sessions.signIn(#require(SessionToken("bearer")))
    return try DialedClient(
      server: #require(URL(string: "https://api.test")), sessions: sessions, transport: server
    )
  }

  @Test func `a starter has only what the server knows`() async throws {
    let starter = ClosetPiece(
      id: "P1", name: "Tee", brand: nil, category: "top", type: nil, group: "tops",
      isRetired: false, isGeneric: true, isReading: false, worksAt: nil, record: nil, photo: nil
    )
    #expect(try await piece() == PieceDetail(knowing: starter))
    #expect(server.requests.map(\.path) == ["/v1/closet/pieces/P1"])
  }

  @Test func `a product read from its page has everything`() async throws {
    let detail = try await piece([
      "name": "Rover", "brand": "Janji", "category": "cape", "type": "halfZip", "group": "capes",
      "generic": false, "retired": true, "retiredAt": "2026-12-02T12:00:00.000Z", "size": "M",
      "color": "Midnight", "colorName": "navy", "colorHex": "#1f2a44", "visibility": "reflective",
      "stated": ["weight": "mid", "windResistant": false, "waterResistant": true],
      "effective": [
        "weight": "airy", "fabric": "merino", "windResistant": true, "waterResistant": false
      ],
      "range": ["lowC": 3.5, "highC": 8],
      "record": [
        "runCount": 9, "verdictCount": 7, "dialedCount": 5, "warmCount": 2, "coldCount": 0,
        "mileageM": 81000.5, "buckets": [], "pairsWith": []
      ],
      "photo": ["thumb": "/t", "card": "/c?v=v2", "full": "/f", "checking": true],
      "defaults": ["categoryHint": NSNull()],
      "composition": [
        "verbatim": "Body: wool",
        "parts": [["part": "Body", "materials": [["material": "wool", "pct": 87.5]]]]
      ],
      "link": [
        "url": "https://janji.com/rover", "specSource": "janji.com",
        "outcome": ["kind": "found", "source": "www.janji.com"]
      ]
    ])
    let rover = ClosetPiece(
      id: "P1", name: "Rover", brand: "Janji", category: "cape", type: "halfZip", group: "capes",
      isRetired: true, isGeneric: false, isReading: false, worksAt: WorksAt(lowC: 3.5, highC: 8),
      record: .init(runs: 9, judged: 7, dialed: 5, warm: 2, cold: 0, metres: 81000.5),
      photo: .init(version: "v2", isChecking: true)
    )
    #expect(detail == PieceDetail(
      piece: rover, retiredAt: Date(timeIntervalSince1970: 1_796_212_800), size: "M",
      color: .init(name: "navy", colorway: "Midnight", hex: "#1f2a44"), visibility: "reflective",
      stated: .init(weight: "mid", wind: .lacks, water: .holds),
      effective: .init(
        weight: "airy", fabric: "merino", wind: .holds, water: .lacks
      ),
      composition: Composition(
        verbatim: "Body: wool",
        parts: [.init(name: "Body", materials: [.init(name: "wool", percent: 87.5)])]
      ),
      isProduct: true,
      shop: .init(
        url: "https://janji.com/rover", outcome: .found(source: "www.janji.com"),
        specSource: "janji.com"
      )
    ))
  }

  @Test(arguments: [
    (#"{"kind": "nothing", "source": "janji.com"}"#, LinkOutcome.nothing(source: "janji.com")),
    (#"{"kind": "unread", "retrying": true}"#, .unread(source: nil, isRetrying: true)),
    (#"{"kind": "mismatch"}"#, .mismatch), (#"{"kind": "reading"}"#, .reading),
    (#"{"kind": "noIdentity"}"#, .noIdentity), (#"{"kind": "unconfirmed"}"#, .unconfirmed),
    (#"{"kind": "noProduct"}"#, .noProduct), (#"{"kind": "guessed"}"#, nil)
  ])
  func `each outcome of a read is its own`(sent: String, outcome: LinkOutcome?) async throws {
    let json = try JSONSerialization.jsonObject(with: Data(sent.utf8))
    let detail = try await piece(["link": ["outcome": json]])
    #expect(detail.shop.outcome == outcome)
    #expect(detail.piece.isReading == (outcome == .reading))
  }

  @Test func `a piece that is not the runner's is refused`() async throws {
    server.answer = .init(
      status: 404, type: "application/problem+json",
      body: #"{"code": "NOT_FOUND", "status": 404, "title": "Not found"}"#
    )
    let failure = await #expect(throws: APIFailure.self) { try await client().piece("P2") }
    guard case let .refused(problem) = failure else {
      Issue.record("\(String(describing: failure))")
      return
    }
    #expect(problem.code == .notFound)
  }
}
