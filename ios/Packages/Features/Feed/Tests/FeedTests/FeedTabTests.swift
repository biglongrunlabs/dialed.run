import DialedAPI
import DialedDomain
import DialedMedia
import DialedTestSupport
import Feed
import Foundation
import Testing

/// The feed's two views, and the line about the weather over the posts.
@MainActor
final class FeedTabTests {
  private let source = ToldFeed()
  private let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  private let clock = SettableClock(runStart + 7200)
  private var calls = 0

  deinit {
    try? FileManager.default.removeItem(at: folder)
  }

  private func model() -> FeedModel {
    FeedModel(
      source: source, waitingRuns: source,
      photos: PhotoLoader(source: source, folder: folder, clock: clock), clock: clock, stale: 300,
      exits: .init {} log: { _ in } openTheCall: { [weak self] in self?.calls += 1 }
    )
  }

  @Test func `it opens on Your conditions for a runner who follows nobody, until they pick`() async {
    let model = model()
    #expect(model.tab == .following)
    source.answer(page(following: 0))
    await model.appear()
    #expect(model.tab == .conditions)
    model.tab = .following
    #expect(model.tab == .following)
    source.answer(page("1", following: 1))
    await model.refresh()
    model.tab = .conditions
    await model.refresh()
    #expect(model.tab == .conditions)
  }

  @Test func `a runner who follows someone starts on Following`() async {
    source.answer(page(following: 1))
    let model = model()
    await model.appear()
    #expect(model.tab == .following)
    #expect(FeedTab.allCases.map(\.name.text) == ["Following", "Your conditions"])
  }

  @Test func `pulling down reads the weather again where that is what is shown`() async {
    source.answer(page("1"))
    let model = model()
    await model.refresh()
    #expect(source.places == 0)
    model.tab = .conditions
    await model.refresh()
    #expect(source.places == 1)
    #expect(model.conditions.content == .noCity)
  }

  @Test func `a page of the website that closes has the weather and the line read again`() async {
    source.answer(page("1"))
    let model = model()
    await model.appear()
    #expect(source.places == 0)
    #expect(model.line == nil)
    model.tab = .conditions
    source.saved(.success(worn(matched: .init(runners: 6, groups: [], summary: nil))))
    await model.reload()
    #expect(source.places == 1)
    #expect(model.line != nil)
  }

  @Test func `a page closed while Following is shown has the weather read on its next visit`() async {
    source.answer(page("1"))
    let model = model()
    await model.appear()
    model.tab = .conditions
    source.place(.success(FeedPlace(spot: Spot(latitude: 45.52, longitude: -122.68), city: "Portland")))
    await model.conditions.appear()
    model.tab = .following
    source.place(.success(FeedPlace(spot: Spot(latitude: 59.91, longitude: 10.75), city: "Oslo")))
    await model.reload()
    #expect(source.places == 1)
    model.tab = .conditions
    await model.conditions.appear()
    #expect(source.places == 2)
    await model.conditions.appear()
    #expect(source.places == 2)
  }

  @Test func `the line says how many ran in the runner's weather, once enough did`() async {
    source.answer(page("1"))
    source.saved(.success(worn(matched: .init(runners: 6, groups: [], summary: nil))))
    let model = model()
    #expect(model.line == nil)
    await model.appear()
    #expect(model.line?.same.shown == "Same conditions · Feels [41–47°] · damp")
    #expect(model.line?.sentence.shown == "6 runners logged feels 44° damp in the last 3 days.")

    source.saved(.success(worn(days: 14, matched: .init(runners: 9, groups: [], summary: nil))))
    await model.refresh()
    #expect(model.line?.sentence.shown == "9 runners logged feels 44° damp in the last 2 weeks.")

    source.saved(.failure(APIFailure.unreachable))
    await model.refresh()
    #expect(model.line != nil)
    #expect(model.notice == nil)

    source.saved(.success(worn()))
    await model.refresh()
    #expect(model.line == nil)
  }

  @Test func `a line that comes while the feed is scrolled down is dropped`() async {
    source.answer(page("1"))
    source.saved(.success(worn(matched: .init(runners: 6, groups: [], summary: nil))))
    let model = model()
    #expect(model.isAtTop)
    model.isAtTop = false
    await model.appear()
    #expect(model.line == nil)
    model.isAtTop = true
    await model.refresh()
    #expect(model.line != nil)
    source.saved(.success(nil))
    await model.refresh()
    #expect(model.line == nil)
  }

  @Test func `with no posts there is no line to go over them`() async {
    source.answer(page(following: 2))
    source.saved(.success(worn(matched: .init(runners: 6, groups: [], summary: nil))))
    let model = model()
    await model.appear()
    #expect(model.content == .nobody(followsSomeone: true))
    #expect(model.line == nil)
  }

  @Test func `no line is asked for while the feed cannot be read`() async {
    source.fail(APIFailure.unreachable)
    source.saved(.success(worn(matched: .init(runners: 6, groups: [], summary: nil))))
    let model = model()
    await model.appear()
    #expect(model.line == nil)
  }

  @Test func `the city is set on the website, and the Call is a tab`() {
    let model = model()
    model.setCity()
    #expect(model.page == .howYouRun)
    model.openTheCall()
    #expect(calls == 1)
  }
}
