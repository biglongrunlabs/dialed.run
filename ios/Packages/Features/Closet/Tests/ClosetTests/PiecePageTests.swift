@testable import Closet
import DialedDomain
import DialedMedia
import Foundation
import Testing

private let units = Units(temperature: .fahrenheit, distance: .miles)

/// A plain piece, but for what a test says.
private func made(
  isRetired: Bool = false, isGeneric: Bool = false, brand: String? = "Janji",
  worksAt: WorksAt? = nil, record: ClosetPiece.Record? = nil, photo: ClosetPiece.Photo? = nil,
  retiredAt: Date? = nil, size: String? = nil, color: PieceDetail.Color = .init(),
  visibility: String? = nil, stated: PieceDetail.Facts = .init(),
  effective: PieceDetail.Facts = .init(), composition: Composition? = nil,
  isProduct: Bool = false, shop: PieceDetail.Shop = .init()
) throws -> PiecePage {
  let piece = ClosetPiece(
    id: "P1", name: "Rover Half-zip", brand: brand, category: "top", type: "halfZip",
    group: "tops", isRetired: isRetired, isGeneric: isGeneric, isReading: false, worksAt: worksAt,
    record: record, photo: photo
  )
  return try PiecePage(
    PieceDetail(
      piece: piece, retiredAt: retiredAt, size: size, color: color, visibility: visibility,
      stated: stated, effective: effective, composition: composition, isProduct: isProduct,
      shop: shop
    ),
    in: units, zone: #require(TimeZone(identifier: "America/Chicago"))
  )
}

struct PiecePageTests {
  @Test func `a piece with nothing known is its name, its kind and why`() throws {
    let page = try made()
    #expect(page.name == "Janji Rover Half-zip")
    #expect(page.kind == Forms(shown: "Top · Half-zip", said: "Top, Half-zip"))
    #expect(page.tags.isEmpty)
    #expect(page.record == Forms("No runs yet"))
    #expect(page.range == nil)
    #expect(page.isUntested)
    #expect(page.shop == nil && page.color == nil && page.shade == nil && page.photo == nil)
    #expect(page.madeOf == nil && page.facts.isEmpty && page.correction == nil)
    #expect(!page.isChecking)
  }

  @Test func `a worn piece says its record and where it works, in the runner's units`() throws {
    let page = try made(
      worksAt: WorksAt(lowC: 3.3, highC: 7.8),
      record: .init(runs: 9, judged: 9, dialed: 8, warm: 0, cold: 0, metres: 82076), size: "M"
    )
    #expect(page.kind.shown == "Top · Half-zip · M")
    #expect(page.record.shown == "51 mi logged · 8/9 dialed")
    #expect(page.range?.words.text == "Works at")
    #expect(page.range?.degrees == Forms(shown: "38–46°", said: "38 to 46 degrees"))
    #expect(!page.isUntested)
  }

  @Test func `only a piece never judged, with no range, is untested`() throws {
    let judged = ClosetPiece.Record(runs: 2, judged: 1, dialed: 0, warm: 0, cold: 0, metres: 0)
    let unjudged = ClosetPiece.Record(runs: 2, judged: 0, dialed: 0, warm: 0, cold: 0, metres: 0)
    #expect(try !made(record: judged).isUntested)
    #expect(try made(record: unjudged).isUntested)
    #expect(try !made(worksAt: WorksAt(lowC: 3, highC: 8), record: unjudged).isUntested)
  }

  @Test func `a retired piece says since when, and is put back rather than edited`() throws {
    // 2026-09-13 at 03:00 in UTC, which is still the 12th in Chicago.
    let page = try made(
      isRetired: true, worksAt: WorksAt(lowC: 3.3, highC: 7.8),
      retiredAt: Date(timeIntervalSince1970: 1_789_268_400)
    )
    #expect(page.tags == [Forms("Retired Sep 12")])
    #expect(page.range?.words.text == "Worked at")
    #expect(page.actions.map(\.id) == ["Unretire", "Delete"])
    #expect(page.actions.map(\.page) == [.piece(id: "P1"), .piece(id: "P1")])
    #expect(try made(isRetired: true).tags == [Forms("Retired")])
  }

  @Test func `a piece in use is edited, retired or deleted on the website`() throws {
    let actions = try made().actions
    #expect(actions.map(\.words.text) == ["Edit", "Retire", "Delete"])
    #expect(actions.map(\.page) == [.edit(id: "P1"), .piece(id: "P1"), .piece(id: "P1")])
  }

  @Test func `a starter is tagged, and only a shared product can be corrected`() throws {
    let starter = try made(isGeneric: true, isProduct: false)
    #expect(starter.name == "Rover Half-zip")
    #expect(starter.tags == [Forms("Generic")])
    #expect(try made(isProduct: true).correction == .piece(id: "P1"))
  }

  @Test func `a photo is shown at its full size, and says when it is being checked`() throws {
    let page = try made(photo: .init(version: "v2", isChecking: true))
    #expect(page.photo == .piece(id: "P1", size: .full, version: "v2"))
    #expect(page.isChecking)
    #expect(try !made(photo: .init(version: "v2", isChecking: false)).isChecking)
  }

  @Test func `its colour is the name, then the brand's word, beside the shade`() throws {
    let page = try made(color: .init(name: "navy", colorway: "Midnight", hex: "#1f2a44"))
    #expect(page.color == Forms(shown: "navy · Midnight", said: "navy, Midnight"))
    #expect(page.shade == "#1f2a44")
    #expect(try made(color: .init(name: "navy", colorway: "")).color == Forms("navy"))
  }

  @Test func `what the page lent is marked, and said with where it is from`() throws {
    let page = try made(
      visibility: "reflective", stated: .init(weight: "mid", wind: .holds),
      effective: .init(
        weight: "mid", fabric: "merino", wind: .holds, water: .holds
      ),
      shop: .init(
        url: "https://janji.com/rover", outcome: .found(source: "janji.com"),
        specSource: "janji.com"
      )
    )
    #expect(page.facts == [
      .init(words: Forms("midweight"), isLent: false),
      .init(words: Forms(shown: "merino", said: "merino, from janji.com"), isLent: true),
      .init(words: Forms("wind resistant"), isLent: false),
      .init(
        words: Forms(shown: "water resistant", said: "water resistant, from janji.com"),
        isLent: true
      ),
      .init(words: Forms("reflective trim"), isLent: false)
    ])
    #expect(page.shop?.site.name == "janji.com")
    #expect(page.shop?.outcome?.said == "Specs from janji.com, Some values are from janji.com")
  }

  @Test func `stated values alone are nobody's loan`() throws {
    let facts = PieceDetail.Facts(
      weight: "heavy", fabric: "down", wind: .lacks, water: .holds
    )
    let page = try made(
      visibility: "plain", stated: facts, effective: facts,
      shop: .init(url: "https://janji.com", outcome: .found(source: "janji.com"))
    )
    #expect(page.facts.map(\.words.shown) == ["heavyweight", "down", "water resistant"])
    #expect(page.facts.allSatisfy { !$0.isLent })
    #expect(page.shop?.outcome?.said == "Specs from janji.com")
  }

  @Test func `a lent value with no site to name is from the maker's page`() throws {
    let page = try made(effective: .init(weight: "light"))
    #expect(page.facts.map(\.words.said) == ["lightweight, from the maker's page"])
  }

  @Test func `a link nobody has read has no line, and one that is no link is not shown`() throws {
    let shop = try #require(try made(shop: .init(url: "https://janji.com")).shop)
    #expect(shop.outcome == nil)
    #expect(try made(shop: .init(url: "http://janji.com", outcome: .reading)).shop == nil)
  }

  @Test func `a label with parts is a row for each, in the brand's order`() throws {
    let madeOf = try #require(try made(
      composition: Composition(verbatim: "Body: …", parts: [
        .init(name: "Body", materials: [
          .init(name: "polyester", percent: 87), .init(name: "elastane", percent: 13)
        ]),
        .init(name: nil, materials: [.init(name: "nylon", percent: nil)])
      ]),
      shop: .init(specSource: "janji.com")
    ).madeOf)
    #expect(madeOf.title == Forms(
      shown: "COMPOSITION · FROM janji.com", said: "Composition, from janji.com"
    ))
    #expect(madeOf.rows == [
      .init(
        id: 0, part: "Body",
        materials: Forms(shown: "87% polyester · 13% elastane", said: "87% polyester, 13% elastane")
      ),
      .init(id: 1, part: nil, materials: Forms("nylon"))
    ])
    #expect(madeOf.credit == "As labelled by Janji")
  }

  @Test func `a label of one part is shown as it is written`() throws {
    let one = Composition.Part(name: nil, materials: [.init(name: "wool", percent: 100)])
    let madeOf = try #require(
      try made(brand: nil, composition: Composition(verbatim: "100% wool", parts: [one])).madeOf
    )
    #expect(madeOf.title == Forms(shown: "MADE OF", said: "Made of"))
    #expect(madeOf.rows == [.init(id: 0, part: nil, materials: Forms("100% wool"))])
    #expect(madeOf.credit == nil)
    #expect(try made(composition: Composition(verbatim: nil, parts: [one])).madeOf == nil)
  }
}
