import DialedAPI
import DialedDesignCore
import DialedDomain
import DialedMedia
import DialedTestSupport
import Feed
import Foundation
import Testing

/// Why the feed is not up to date moves nothing while its place is out of view.
@MainActor
final class NoticePlaceTests {
  private static let dropped = CopyKey.failure(.connectionDropped)
  private static let ourEnd = CopyKey.failure(.ourEnd)

  private let source = ToldFeed()
  private let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  private let clock = SettableClock(runStart + 7200)

  deinit {
    try? FileManager.default.removeItem(at: folder)
  }

  /// A feed with a run in it.
  private func read(next: String? = nil) async -> FeedModel {
    source.answer(page("1", next: next))
    let model = FeedModel(
      source: source, waitingRuns: source,
      photos: PhotoLoader(source: source, folder: folder, clock: clock), clock: clock, stale: 300,
      exits: .init {} log: { _ in } openTheCall: {}
    )
    await model.appear()
    return model
  }

  @Test func `with its place in view it comes and goes at once`() async {
    let model = await read()
    #expect(model.noticePlace.isInView)
    #expect(model.noticePlace.shown == nil)
    source.fail(APIFailure.unreachable)
    await model.reload()
    #expect(model.noticePlace.shown?.cause == Self.dropped)
    source.answer(page("1"))
    await model.reload()
    #expect(model.noticePlace.shown == nil)
  }

  @Test func `out of view it waits, and only the latest is there on the way back`() async {
    let model = await read()
    model.noticePlace.isInView = false
    source.fail(APIFailure.unreachable)
    await model.reload()
    #expect(model.notice == Self.dropped)
    #expect(model.noticePlace.shown == nil)
    source.fail(APIFailure.unreadable(status: 500))
    await model.reload()
    #expect(model.noticePlace.shown == nil)
    model.noticePlace.isInView = true
    #expect(model.noticePlace.shown?.cause == Self.ourEnd)

    model.noticePlace.isInView = false
    #expect(model.noticePlace.shown?.cause == Self.ourEnd)
    source.answer(page("1"))
    await model.reload()
    #expect(model.notice == nil)
    #expect(model.noticePlace.shown?.cause == Self.ourEnd)
    model.noticePlace.isInView = true
    #expect(model.noticePlace.shown == nil)
  }

  @Test func `one that came and went out of view is never there`() async {
    let model = await read()
    model.noticePlace.isInView = false
    source.fail(APIFailure.unreachable)
    await model.reload()
    source.answer(page("1"))
    await model.reload()
    model.noticePlace.isInView = true
    #expect(model.noticePlace.shown == nil)
  }

  @Test func `a second failure like the first is said too, once its place is in view`() async {
    let model = await read()
    source.fail(APIFailure.unreachable)
    await model.reload()
    #expect(model.noticePlace.shown?.failures == 1)
    await model.reload()
    #expect(model.noticePlace.shown?.failures == 2)
    model.noticePlace.isInView = false
    await model.reload()
    #expect(model.noticePlace.shown?.failures == 2)
    model.noticePlace.isInView = true
    #expect(model.noticePlace.shown?.failures == 3)
    // Nothing new, so nothing to say on the way past it again.
    model.noticePlace.isInView = false
    model.noticePlace.isInView = true
    #expect(model.noticePlace.shown?.failures == 3)
  }

  @Test func `more that does not come is told at the end of the feed, once that is in view`() async {
    let model = await read(next: "a")
    let place = model.pagingPlace
    #expect(!place.isInView)
    place.isInView = true
    source.during {
      await #expect(model.paging.isSending)
      await #expect(place.shown.isSending)
      await MainActor.run { place.isInView = false }
    }
    source.fail(APIFailure.unreachable)
    await model.showMore()
    #expect(!model.paging.isSending)
    #expect(place.shown.failure == nil)
    place.isInView = true
    #expect(place.shown == model.paging)
    #expect(place.shown.failure?.cause == "Your connection dropped.")
    #expect(place.shown.failures == 1)
  }

  @Test func `asked again before it was told, only the last answer is`() async {
    let model = await read(next: "a")
    let place = model.pagingPlace
    source.fail(APIFailure.unreachable)
    await model.showMore()
    source.answer(page("2"), after: "a")
    await model.showMore()
    place.isInView = true
    #expect(place.shown.failure == nil)
    #expect(!place.shown.isSending)
  }

  @Test func `a feed that is read again takes back that more did not come`() async {
    let model = await read(next: "a")
    let place = model.pagingPlace
    place.isInView = true
    source.fail(APIFailure.unreachable)
    await model.showMore()
    #expect(place.shown.failures == 1)
    source.answer(page("1", next: "a"))
    await model.reload()
    #expect(place.shown.failures == 0)
  }
}
