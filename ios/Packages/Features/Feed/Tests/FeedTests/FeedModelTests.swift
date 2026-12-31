import DialedAPI
import DialedDesignCore
import DialedDomain
import DialedMedia
import DialedTestSupport
import Feed
import Foundation
import Testing

@MainActor
final class FeedModelTests {
  private static let fiveMinutes: TimeInterval = 300

  private let source = ToldFeed()
  private let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  private let clock = SettableClock(runStart + 7200)
  private var gates = 0
  private var logged: [UUID] = []

  deinit {
    try? FileManager.default.removeItem(at: folder)
  }

  private func model() -> FeedModel {
    FeedModel(
      source: source, waitingRuns: source,
      photos: PhotoLoader(source: source, folder: folder, clock: clock), clock: clock,
      stale: Self.fiveMinutes,
      exits: .init { [weak self] in self?.gates += 1 } log: { [weak self] in
        self?.logged.append($0)
      } openTheCall: {}
    )
  }

  private func ids(_ model: FeedModel) -> [String] {
    guard case let .posts(tiles) = model.content else { return [] }
    return tiles.map(\.id)
  }

  @Test func `nothing is known before the first read`() {
    let model = model()
    #expect(model.screen == .feed)
    #expect(model.content == .loading)
    #expect(model.more == .nothing)
    #expect(model.readyToLog == nil)
    #expect(model.page == nil)
  }

  @Test(arguments: [(0, false), (1, true)])
  func `a feed with no posts says whether anyone is followed`(
    following: Int, followsSomeone: Bool
  ) async {
    source.answer(page(following: following))
    let model = model()
    await model.appear()
    #expect(model.content == .nobody(followsSomeone: followsSomeone))
    #expect(model.more == .nothing)
    #expect(!model.isLoading)
  }

  @Test func `one page needs no end`() async {
    source.answer(page("1", "2"))
    let model = model()
    await model.appear()
    #expect(ids(model) == ["1", "2"])
    #expect(model.more == .nothing)
  }

  @Test func `a post's age is counted from the read`() async {
    source.answer(page("1"))
    let model = model()
    await model.appear()
    clock.time += 3600
    guard case let .posts(tiles) = model.content else {
      Issue.record("no posts")
      return
    }
    #expect(tiles.map(\.posted.shown) == ["2h ago"])
  }

  @Test func `more posts follow the last one, to the end`() async {
    source.answer(page("1", next: "a"))
    source.answer(page("2", next: "b"), after: "a")
    source.answer(page("3"), after: "b")
    let model = model()
    await model.appear()
    #expect(model.more == .offered)
    source.during { await #expect(model.paging.isSending) }
    await model.showMore()
    #expect(ids(model) == ["1", "2"])
    #expect(model.more == .offered)
    await model.showMore()
    #expect(ids(model) == ["1", "2", "3"])
    #expect(model.more == .end)
    await model.showMore()
    #expect(source.asked == [nil, "a", "b"])
  }

  @Test func `a second press while more is on its way asks nothing`() async {
    source.answer(page("1", next: "a"))
    source.answer(page("2"), after: "a")
    let model = model()
    await model.appear()
    source.during { await model.showMore() }
    await model.showMore()
    #expect(source.asked == [nil, "a"])
    #expect(ids(model) == ["1", "2"])
  }

  @Test func `more that cannot be read leaves what is shown`() async {
    source.answer(page("1", next: "a"))
    source.answer(page("2"), after: "a")
    let model = model()
    await model.appear()
    source.fail(APIFailure.unreachable)
    await model.showMore()
    #expect(model.paging.failure?.cause == "Your connection dropped.")
    #expect(model.paging.failure?.canRetry == true)
    #expect(model.more == .offered)
    #expect(ids(model) == ["1"])
    #expect(model.notice == nil)
    source.fail(CancellationError())
    await model.showMore()
    #expect(model.paging.failure == nil)
    #expect(!model.paging.isSending)
    source.answer(page("2"), after: "a")
    await model.showMore()
    #expect(ids(model) == ["1", "2"])
  }

  @Test(arguments: [true, false])
  func `more of a feed read again meanwhile is dropped`(fails: Bool) async {
    source.answer(page("1", next: "a"))
    source.answer(page("2"), after: "a")
    let model = model()
    await model.appear()
    source.during { [source] in
      source.answer(page("9", next: "z"))
      await model.refresh()
      if fails {
        source.fail(APIFailure.unreachable)
      }
    }
    await model.showMore()
    #expect(ids(model) == ["9"])
    #expect(model.more == .offered)
    #expect(model.paging == ControlModel())
  }

  @Test func `coming back soon asks nothing, and later reads as many pages`() async {
    source.answer(page("1", next: "a"))
    source.answer(page("2", next: "b"), after: "a")
    let model = model()
    await model.appear()
    await model.showMore()
    clock.time += Self.fiveMinutes
    await model.appear()
    #expect(source.asked == [nil, "a"])
    clock.time += 1
    source.answer(page("0", next: "a"))
    await model.appear()
    #expect(source.asked == [nil, "a", nil, "a"])
    #expect(ids(model) == ["0", "2"])
    #expect(model.more == .offered)
  }

  @Test func `fewer pages than were shown is every one there is`() async {
    source.answer(page("1", next: "a"))
    source.answer(page("2"), after: "a")
    let model = model()
    await model.appear()
    await model.showMore()
    clock.time += Self.fiveMinutes + 1
    source.answer(page("3"))
    await model.appear()
    #expect(ids(model) == ["3"])
    #expect(model.more == .nothing)
  }

  @Test func `pulling it down reads the first page`() async {
    source.answer(page("1", next: "a"))
    source.answer(page("2"), after: "a")
    let model = model()
    await model.appear()
    await model.showMore()
    source.during { await #expect(model.isLoading) }
    await model.refresh()
    #expect(source.asked == [nil, "a", nil])
    #expect(ids(model) == ["1"])
    #expect(model.more == .offered)
  }

  @Test func `with no signal there is only the reason, until there is one`() async {
    source.fail(APIFailure.unreachable)
    let model = model()
    await model.appear()
    #expect(model.content == .nothing)
    #expect(model.notice == .failure(.connectionDropped))
    #expect(model.failures == 1)
    #expect(gates == 0)
    source.answer(page("1"))
    await model.refresh()
    #expect(model.notice == nil)
    #expect(ids(model) == ["1"])
  }

  @Test func `a failed read keeps the posts`() async {
    source.answer(page("1"))
    let model = model()
    await model.appear()
    source.fail(APIFailure.unreadable(status: 500))
    await model.refresh()
    #expect(model.notice == .failure(.ourEnd))
    #expect(ids(model) == ["1"])
  }

  @Test func `a cancelled read says nothing`() async {
    source.fail(CancellationError())
    let model = model()
    await model.appear()
    #expect(model.content == .loading)
    #expect(model.failures == 0)
  }

  @Test func `a refusal for something unfinished asks the root`() async {
    let body = #"{"code":"TERMS_NOT_ACCEPTED","status":403,"title":"No"}"#
    let refusal = APIFailure(
      status: 403, contentType: "application/problem+json", body: Data(body.utf8)
    )
    source.answer(page("1", next: "a"))
    let model = model()
    await model.appear()
    source.fail(refusal)
    await model.refresh()
    #expect(gates == 1)
    await model.showMore()
    #expect(gates == 2)
  }

  @Test func `a run ready to log is named until it is logged`() async {
    let run = ReadyRun(
      id: UUID(), distance: Distance(metres: 10000), duration: RunDuration(seconds: 2892)
    )
    source.wait(for: run)
    source.answer(page("1"))
    let model = model()
    model.logWaitingRun()
    #expect(logged.isEmpty)
    await model.appear()
    #expect(model.readyToLog?.shown == "6.2 mi today is ready to log")
    model.logWaitingRun()
    #expect(logged == [run.id])
    source.wait(for: nil)
    await model.appear()
    #expect(model.readyToLog == nil)
    source.wait(for: run)
    await model.refresh()
    #expect(model.readyToLog != nil)
  }

  @Test func `a run found after the feed was read is named without reading it again`() async {
    source.answer(page("1"))
    let model = model()
    await model.appear()
    #expect(model.readyToLog == nil)
    let reads = model.reads
    source.wait(for: ReadyRun(
      id: UUID(), distance: Distance(metres: 10000), duration: RunDuration(seconds: 2892)
    ))
    await model.readWaitingRun()
    #expect(model.readyToLog?.shown == "6.2 mi today is ready to log")
    #expect(model.reads == reads)
  }

  @Test func `a runner is found on the website`() {
    let model = model()
    model.findARunner()
    #expect(model.page == .findARunner)
  }

  @Test func `a photo is the loader's`() async throws {
    let address = PhotoAddress.kit(id: "1", photo: "p")
    #expect(try await model().photo(address) == Data("\(address)".utf8))
  }
}
