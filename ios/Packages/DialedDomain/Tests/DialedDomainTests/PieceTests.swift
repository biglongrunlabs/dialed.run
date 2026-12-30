@testable import DialedDomain
import Foundation
import Testing

private func piece(
  category: String = "top", type: String? = "halfZip", record: ClosetPiece.Record? = nil
) -> ClosetPiece {
  ClosetPiece(
    id: "P1", name: "Rover", brand: "Janji", category: category, type: type, group: "tops",
    isRetired: false, isGeneric: false, isReading: true, worksAt: WorksAt(lowC: 3, highC: 8),
    record: record, photo: nil
  )
}

struct PieceTests {
  private let web: ClosetFile

  init() throws {
    web = try Golden("closet").file
  }

  @Test func `its kind is the web's, drawn and said`() {
    for row in web.kinds {
      let kind = piece(category: row.category, type: row.type).kind(size: nil)
      #expect(kind == Forms(shown: row.shown, said: row.said))
    }
    for row in web.saidWords {
      #expect(Forms(garment: row.shown) == Forms(shown: row.shown, said: row.said))
    }
  }

  @Test func `its size follows its kind, and unknown words are left out`() {
    #expect(piece().kind(size: "M") == Forms(shown: "Top · Half-zip · M", said: "Top, Half-zip, M"))
    #expect(piece().kind(size: "").shown == "Top · Half-zip")
    #expect(piece(category: "cape", type: "poncho").kind(size: "M") == Forms("M"))
  }

  @Test func `a link names its site as the web does, and opens the same address`() {
    for row in web.linkDomains {
      let site = ShopSite(row.link)
      #expect(site?.name == row.out, "\(row.link)")
      #expect(site?.link.absoluteString == (row.out == nil ? nil : row.link))
    }
    #expect(ShopSite(nil) == nil)
  }

  @Test func `its record is how far it ran, then how it did`() {
    func line(_ judged: Int, _ metres: Double) -> Forms {
      piece(record: .init(runs: 9, judged: judged, dialed: 1, warm: 0, cold: 0, metres: metres)).line(in: .miles)
    }
    #expect(line(2, 82076) == Forms(
      shown: "51 mi logged · 1/2 dialed", said: "51 miles logged, 1 of 2 runs dialed"
    ))
    #expect(line(0, 82076) == Forms(shown: "51 mi logged", said: "51 miles logged"))
    #expect(line(2, 0) == Forms(shown: "1/2 dialed", said: "1 of 2 runs dialed"))
    #expect(line(0, 0) == Forms("No verdict yet"))
    #expect(piece().line(in: .miles) == Forms("No runs yet"))
  }

  @Test(arguments: [
    (LinkOutcome.found(source: "Janji.com"), "[SPECS FROM Janji.com]", "Specs from Janji.com"),
    (.found(source: nil), "[SPECS FROM THE PAGE]", "Specs from the page"),
    (.nothing(source: "janji.com"), "[NO SPECS ON janji.com]", "No specs on janji.com"),
    (.unread(source: "janji.com", isRetrying: false), "[COULDN'T READ janji.com]", "Couldn't read janji.com"),
    (
      .unread(source: nil, isRetrying: true), "[COULDN'T READ THE PAGE] · TRYING AGAIN TODAY",
      "Couldn't read the page, Trying again today"
    ),
    (
      .mismatch, "[PAGE DOESN'T MATCH THIS PIECE] · CHECK THE LINK",
      "Page doesn't match this piece, Check the link"
    ),
    (
      .reading, "[READING THE PAGE] · USUALLY UNDER A MINUTE",
      "Reading the page, Usually under a minute"
    ),
    (.noIdentity, "[NOT READ] · ADD A BRAND AND MODEL", "Not read, Add a brand and model"),
    (
      .unconfirmed, "[NOT READ YET] · CONFIRM YOUR EMAIL TO READ IT",
      "Not read yet, Confirm your email to read it"
    ),
    (.noProduct, "[NOT READ]", "Not read")
  ])
  func `what its link's read found is one line`(outcome: LinkOutcome, shown: String, said: String) {
    #expect(outcome.line(hasLent: false) == Forms(shown: shown, said: said))
  }

  @Test func `lent values are drawn grey, and said with where they are from`() {
    #expect(LinkOutcome.found(source: "janji.com").line(hasLent: true) == Forms(
      shown: "[SPECS FROM janji.com] · GREY VALUES ARE FROM THE PAGE",
      said: "Specs from janji.com, Some values are from janji.com"
    ))
    #expect(
      LinkOutcome.found(source: nil).line(hasLent: true).said
        == "Specs from the page, Some values are from the maker's page"
    )
    #expect(LinkOutcome.nothing(source: nil).line(hasLent: true).said == "No specs on the page")
  }

  @Test func `a weight and a visibility have words where they say something`() {
    #expect(["light", "mid", "heavy", "airy"].map(PieceCopy.weight) == [
      "lightweight", "midweight", "heavyweight", nil
    ])
    #expect(["reflective", "hi_viz", "plain"].map(PieceCopy.visibility) == [
      "reflective trim", "hi-viz", nil
    ])
  }

  @Test(arguments: [
    (87.0, "87% polyester"), (12.5, "12.5% polyester"), (0, "0% polyester"), (nil, "polyester")
  ])
  func `a material is its share as the label has it`(percent: Double?, words: String) {
    #expect(Composition.Material(name: "polyester", percent: percent).words == words)
  }

  @Test func `a label keeps its parts as they are written`() {
    let wool = Composition.Material(name: "wool", percent: 87)
    let label = Composition(verbatim: "Body: wool", parts: [.init(name: "Body", materials: [wool])])
    #expect(label.verbatim == "Body: wool")
    #expect(label.parts.map(\.name) == ["Body"])
    #expect(label.parts.first?.materials == [wool])
  }

  @Test func `an answer is one of two`() {
    #expect(Answer(true) == .holds)
    #expect(Answer(false) == .lacks)
  }

  @Test func `what the closet knows of a piece leaves the rest unsaid`() {
    let known = PieceDetail(knowing: piece())
    #expect(known.piece == piece())
    #expect(known == PieceDetail(
      piece: piece(), retiredAt: nil, size: nil, color: .init(), visibility: nil,
      stated: .init(), effective: .init(), composition: nil, isProduct: false, shop: .init()
    ))
  }

  @Test func `each page is on the website, but the shop's`() throws {
    let website = try #require(URL(string: "https://dialed.test"))
    let shop = try #require(URL(string: "https://janji.com/rover"))
    let pages: [PieceWebPage] = [.piece(id: "P1"), .edit(id: "P1"), .shop(shop)]
    #expect(pages.map { $0.address(on: website).absoluteString } == [
      "https://dialed.test/closet/P1", "https://dialed.test/auth/login?redirect=/closet/edit/P1",
      "https://janji.com/rover"
    ])
    #expect(Set(pages.map(\.id)).count == pages.count)
    #expect(
      WebPage.addPiece.address(on: website).absoluteString == "https://dialed.test/closet/new"
    )
  }
}
