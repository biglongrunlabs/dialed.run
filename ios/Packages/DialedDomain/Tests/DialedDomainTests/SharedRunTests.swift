import DialedDomain
import Foundation
import Testing

struct SharedRunTests {
  @Test func `a run keeps what the feed says of it, and what was worn`() {
    let post = Post(
      id: "K1", handle: "dana_k", isOwn: false,
      day: RunDay(
        startedAt: Date(timeIntervalSince1970: 1_797_941_040), observedZone: nil, runnerZone: nil
      ),
      distance: Distance(metres: 13035.65), isIndoor: false, device: nil, conditions: nil,
      verdict: .dialed, photos: [], isUnderReview: false
    )
    let crew = WornPiece(id: "1", name: "Crew", brand: nil, kind: nil, flag: nil)
    let run = Entry(
      post: post, duration: RunDuration(seconds: 4212), isJudged: true, tags: [.chafed],
      pieces: [crew]
    )
    #expect(run.post == post)
    #expect(run.duration == RunDuration(seconds: 4212))
    #expect(run.isJudged)
    #expect(run.tags == [.chafed])
    #expect(run.pieces == [crew])
  }

  @Test func `a piece is named with its brand, and one with none is generic`() {
    let shop = ShopSite("https://www.janji.com/rover")
    let named = WornPiece(
      id: "1", name: "Rover Half-zip", brand: "Janji", kind: "Half-zip", flag: .tooMuch, shop: shop
    )
    #expect(named.name == "Janji Rover Half-zip")
    #expect(!named.isGeneric)
    #expect(named.kind == "Half-zip")
    #expect(named.flag == .tooMuch)
    #expect(shop != nil)
    #expect(named.shop == shop)
    let generic = WornPiece(id: "2", name: "L/S crew", brand: nil, kind: nil, flag: nil)
    #expect(generic.name == "L/S crew")
    #expect(generic.isGeneric)
    #expect(generic.shop == nil)
  }

  @Test func `a tag is its words`() {
    #expect(EntryTag.coldFirstMile.label == "cold first mile")
    #expect(EntryTag.chafed.label == "chafed")
  }

  @Test func `a flag and a run's name have their words`() {
    #expect(WornPiece.Flag.allCases.map(\.words.text) == ["Too much", "Not enough"])
    #expect(CopyKey.run(of: "@dana_k") == "@dana_k’s run")
  }
}
