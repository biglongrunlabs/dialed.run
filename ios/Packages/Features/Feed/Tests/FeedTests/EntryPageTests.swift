import DialedDomain
import DialedMedia
@testable import Feed
import Testing

struct EntryPageTests {
  private func shown(
    _ post: Post, isJudged: Bool = true, tags: [EntryTag] = [], pieces: [WornPiece] = []
  ) -> EntryPage {
    EntryPage(
      Entry(
        post: post, duration: RunDuration(seconds: 4212), isJudged: isJudged, tags: tags,
        pieces: pieces
      ),
      in: Units(temperature: .fahrenheit, distance: .miles)
    )
  }

  @Test func `someone else's run is named after them`() {
    let page = shown(post())
    #expect(page.title == Forms(shown: "@dana_k", said: "@dana_k’s run"))
    #expect(page.action == .report)
  }

  @Test func `the runner's own is Your run`() {
    let page = shown(post(isOwn: true))
    #expect(page.title == Forms("Your run"))
    #expect(page.action == .change)
  }

  @Test func `a runner with no username is a runner`() {
    let page = shown(post(handle: nil))
    #expect(page.title == Forms(shown: "A runner", said: "A runner’s run"))
  }

  @Test func `it says when, how far and how fast`() {
    let page = shown(post())
    #expect(page.when.shown == "Tue Dec 22 · 6:04 AM")
    #expect(page.when.said == "Tue Dec 22, 6:04 AM")
    #expect(page.distance == Forms(shown: "8.1mi", said: "8.1 miles"))
    #expect(page.pace == Forms(shown: "8:40 /mi", said: "8 minutes 40 seconds per mile"))
  }

  @Test(arguments: [(true, false, true), (true, true, false), (false, false, false)])
  func `only the runner's own kit with no verdict is asked for one`(
    isOwn: Bool, isJudged: Bool, isAsked: Bool
  ) {
    #expect(shown(post(isOwn: isOwn), isJudged: isJudged).isUnjudged == isAsked)
  }

  @Test func `weather is drawn, credited, and takes Indoor's place`() {
    let range = TemperatureRange(low: Temperature(celsius: 5), high: Temperature(celsius: 5))
    let weather = Post.Conditions(range: range, sky: "Light rain", isProviders: true)
    let page = shown(post(isIndoor: true, conditions: weather))
    #expect(page.conditions == Forms(shown: "41° · Light rain", said: "41 degrees, Light rain"))
    #expect(page.isCredited)
    #expect(page.indoor == nil)
  }

  @Test func `a run indoors says so, and one with nothing known says nothing`() {
    #expect(shown(post(isIndoor: true)).indoor == .feed(.indoor))
    let unknown = shown(post())
    #expect(unknown.indoor == nil)
    #expect(unknown.conditions == nil)
    #expect(!unknown.isCredited)
  }

  @Test func `each piece has its name, its marks and its kind`() {
    let page = shown(post(), pieces: [
      WornPiece(id: "1", name: "Rover Half-zip", brand: "Janji", kind: "Half-zip", flag: .tooMuch),
      WornPiece(id: "2", name: "L/S crew", brand: nil, kind: nil, flag: .notEnough),
      WornPiece(
        id: "3", name: "Pegasus 41", brand: "Nike", kind: "Shoes", flag: nil,
        shop: ShopSite("https://nike.com/x")
      )
    ])
    #expect(page.pieces.map(\.id) == ["1", "2", "3"])
    #expect(page.pieces.map(\.name) == ["Janji Rover Half-zip", "L/S crew", "Nike Pegasus 41"])
    #expect(page.pieces.map { $0.marks.map(\.said) } == [["Too much"], ["Generic", "Not enough"], []])
    #expect(page.pieces.map { $0.shop?.name } == [nil, nil, "nike.com"])
    #expect(page.pieces.map(\.kind) == ["Half-zip", nil, "Shoes"])
  }

  @Test func `tags, photos, the watch and the check are carried over`() {
    let page = shown(
      post(device: "Garmin", verdict: .dialed, photos: ["a", "b"], isUnderReview: true),
      tags: [.coldFirstMile, .chafed]
    )
    #expect(page.tags == ["cold first mile", "chafed"])
    #expect(page.photos == [.kit(id: "1", photo: "a"), .kit(id: "1", photo: "b")])
    #expect(page.device == "Garmin")
    #expect(page.isUnderReview)
    #expect(page.verdict == .dialed)
  }
}
