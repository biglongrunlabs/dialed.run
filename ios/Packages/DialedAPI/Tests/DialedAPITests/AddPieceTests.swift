@testable import DialedAPI
import DialedDomain
import DialedPlatform
import DialedTestSupport
import Foundation
import HTTPTypes
import Testing

struct AddPieceTests {
  private let server = StubServer()

  private func client() async throws -> DialedClient {
    let sessions = SessionStore(keychain: MemoryKeychain())
    try await sessions.signIn(#require(SessionToken("bearer")))
    return try DialedClient(
      server: #require(URL(string: "https://api.test")), sessions: sessions, transport: server
    )
  }

  @Test func `a link is sent to be read, and read again by its id`() async throws {
    server.answer = .init(body: #"{"readId":"R1","state":"pending","values":{}}"#)
    let pending = LinkRead(id: "R1", state: .pending)
    #expect(try await client().startLinkRead("https://janji.com") == pending)
    #expect(try await client().linkRead("R1") == pending)
    #expect(server.requests.map(\.path) == ["/v1/link-reads", "/v1/link-reads/R1"])
    let sent = try JSONSerialization.jsonObject(with: #require(server.bodies.first))
    #expect(sent as? [String: String] == ["url": "https://janji.com"])
  }

  @Test func `everything a page says is read`() async throws {
    server.answer = .init(body: #"""
    {"readId":"R1","state":"filled","values":{"name":"Rover","brand":"Janji","category":"top",
    "type":"halfZip","layer":"mid","weight":"heavy","fabric":"merino","windResistant":true,
    "waterResistant":false}}
    """#)
    let read = LinkRead(id: "R1", state: .filled, values: .init(
      name: "Rover", brand: "Janji", category: .top, type: "halfZip", layer: .mid, weight: .heavy,
      fabric: .merino, wind: .holds, water: .lacks
    ))
    #expect(try await client().linkRead("R1") == read)
    #expect(try await client().startLinkRead("https://janji.com") == read)
  }

  @Test(arguments: ["missed", "paused"])
  func `a read that will say no more is a miss, and unknown words are left out`(
    state: String
  ) async throws {
    server.answer = .init(body: #"""
    {"readId":"R1","state":"\#(state)","values":{"category":"cape","layer":"under",
    "weight":"airy","fabric":"steel"}}
    """#)
    #expect(try await client().linkRead("R1") == LinkRead(id: "R1", state: .missed))
  }

  @Test(arguments: GarmentCategory.allCases)
  func `a piece is sent as its category has it, once for its key`(
    category: GarmentCategory
  ) async throws {
    server.answer = .init(
      status: 201, body: #"{"data":{"id":"01J00000000000000000000000"}}"#,
      headers: ["Location": "/v1/closet/pieces/01J00000000000000000000000"]
    )
    let has = category.attributes
    let piece = NewPiece(
      category: category, type: category.types.first, name: "Rover", brand: "Janji", size: "M",
      color: "Midnight", colorName: .navy, visibilityLevel: .hiViz,
      productUrl: "https://janji.com", gender: .women, layer: has.contains(.layer) ? .mid : nil,
      weight: has.contains(.weight) ? .heavy : nil, fabric: has.contains(.fabric) ? .down : nil,
      windResistant: has.contains(.windResistant) ? .holds : nil,
      waterResistant: has.contains(.waterResistant) ? .lacks : nil
    )
    #expect(try await client().addPiece(piece, key: "KEY") == "01J00000000000000000000000")
    #expect(server.requests.map(\.path) == ["/v1/closet/pieces"])
    #expect(try server.requests.first?.headerFields[#require(.init("Idempotency-Key"))] == "KEY")
    var garment: [String: AnyHashable] = try [
      "category": category.rawValue, "type": #require(category.types.first), "name": "Rover",
      "brand": "Janji", "size": "M", "color": "Midnight", "colorName": "navy",
      "visibilityLevel": "hi_viz", "productUrl": "https://janji.com", "gender": "women"
    ]
    let made: [GarmentAttribute: AnyHashable] = [
      .layer: "mid", .weight: "heavy", .fabric: "down", .windResistant: true,
      .waterResistant: false
    ]
    for (attribute, value) in made where has.contains(attribute) {
      garment[attribute.rawValue] = value
    }
    let sent = try JSONSerialization.jsonObject(with: #require(server.bodies.first))
    #expect(sent as? [String: [String: AnyHashable]] == ["garment": garment])
  }
}
