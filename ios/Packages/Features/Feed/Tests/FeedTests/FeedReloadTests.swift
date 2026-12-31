import DialedDomain
import DialedMedia
import DialedTestSupport
import Feed
import Foundation
import Testing

/// Reading the feed again, with a runner part of the way down it.
@MainActor
final class FeedReloadTests {
  private let source = ToldFeed()
  private let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  private let clock = SettableClock(runStart + 7200)

  deinit {
    try? FileManager.default.removeItem(at: folder)
  }

  private func model() -> FeedModel {
    FeedModel(
      source: source, waitingRuns: source,
      photos: PhotoLoader(source: source, folder: folder, clock: clock), clock: clock, stale: 300,
      exits: .init {} log: { _ in } openTheCall: {}
    )
  }

  private func tiles(_ model: FeedModel) -> [PostTile] {
    guard case let .posts(tiles) = model.content else { return [] }
    return tiles
  }

  @Test func `closing a page of the website keeps every page shown`() async {
    source.answer(page("1", next: "a"))
    source.answer(page("2", next: "b"), after: "a")
    let model = model()
    await model.appear()
    await model.showMore()
    await model.reload()
    #expect(source.asked == [nil, "a", nil, "a"])
    #expect(tiles(model).map(\.id) == ["1", "2"])
    #expect(model.more == .offered)
  }

  @Test func `a page closed while the feed is being read has it read again`() async {
    source.answer(page("1"))
    let model = model()
    let closed = source.meanwhile { [source] in
      source.answer(page("2"))
      await model.reload()
    }
    await model.appear()
    await closed.value
    #expect(source.asked == [nil, nil])
    #expect(tiles(model).map(\.id) == ["2"])
    #expect(!model.isLoading)
    await model.refresh()
    #expect(source.asked.count == 3)
  }

  @Test func `pulled down while it is being read, it is read again with its photos`() async throws {
    source.answer(page("1", next: "a"))
    source.answer(page("2"), after: "a")
    let model = model()
    await model.appear()
    await model.showMore()
    source.answer(FeedPage(posts: [post(photos: ["p"])], next: "a", following: 1))
    let pull = source.meanwhile { await model.refresh() }
    await model.reload()
    await pull.value
    // As many pages as were shown, and then only the first.
    #expect(source.asked == [nil, "a", nil, "a", nil])
    let photo = try #require(tiles(model).first?.photo)
    _ = try await model.photo(photo)
    await model.reload()
    _ = try await model.photo(photo)
    #expect(source.photos == 1)
  }

  @Test func `two who ask while it is being read share the next read`() async {
    source.answer(page("1"))
    let model = model()
    let asked = source.meanwhile {
      async let one: Void = model.reload()
      async let other: Void = model.reload()
      _ = await (one, other)
    }
    await model.appear()
    await asked.value
    #expect(source.asked == [nil, nil])
  }

  @Test func `a read that was called off is made on the next visit`() async {
    source.answer(page("1"))
    let model = model()
    await model.appear()
    source.fail(CancellationError())
    await model.reload()
    source.answer(page("2"))
    await model.appear()
    #expect(tiles(model).map(\.id) == ["2"])
    await model.appear()
    #expect(source.asked.count == 3)
  }

  @Test func `coming back while it is being read asks nothing more`() async {
    source.answer(page("1"))
    let model = model()
    let back = source.meanwhile { await model.appear() }
    await model.appear()
    await back.value
    #expect(source.asked == [nil])
  }

  @Test func `a page asked for while the feed is read again stays`() async {
    source.answer(page("1", next: "a"))
    source.answer(page("2"), after: "a")
    let model = model()
    await model.appear()
    clock.time += 301
    source.during { await model.showMore() }
    await model.appear()
    #expect(tiles(model).map(\.id) == ["1", "2"])
    #expect(model.more == .end)
  }

  @Test func `only a read that works counts, so a failed photo is asked for again`() async {
    source.answer(page("1"))
    let model = model()
    await model.appear()
    #expect(model.reads == 1)
    source.fail(CancellationError())
    await model.reload()
    #expect(model.reads == 1)
    source.answer(page("1"))
    await model.reload()
    #expect(model.reads == 2)
  }

  @Test func `pulling the feed down asks the server for its photos again, once`() async throws {
    source.answer(FeedPage(posts: [post(photos: ["p", "q"])], next: nil, following: 1))
    let model = model()
    await model.appear()
    let photo = try #require(tiles(model).first?.photo)
    _ = try await model.photo(photo)
    await model.reload()
    _ = try await model.photo(photo)
    #expect(source.photos == 1)
    await model.refresh()
    _ = try await model.photo(photo)
    _ = try await model.photo(photo)
    #expect(source.photos == 2)
  }

  @Test func `a post's menu offers what the run's own page does`() async throws {
    source.answer(FeedPage(posts: [post(isOwn: true), post("2")], next: nil, following: 1))
    let model = model()
    #expect(model.isAtTop)
    #expect(model.runPage == nil)
    await model.appear()
    #expect(tiles(model).map(\.action.name) == [.entry(.changeOrDelete), .entry(.report)])
    try model.openAction(of: #require(tiles(model).first))
    #expect(model.runPage == .run(id: "1"))
    try model.openAction(of: #require(tiles(model).last))
    #expect(model.runPage == .report(id: "2"))
  }
}
