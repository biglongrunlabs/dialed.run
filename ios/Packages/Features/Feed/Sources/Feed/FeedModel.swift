public import DialedDesignCore
public import DialedDomain
public import DialedMedia
public import DialedPlatform
public import Foundation
public import Observation
import DialedAPI

/// The runs of everyone the runner follows (iOS-2 item 8). None is kept on the
/// phone, so with no signal there is only the reason (item 15).
@MainActor
@Observable
public final class FeedModel {
  public enum Content: Equatable, Sendable {
    /// Nothing is known yet.
    case loading
    /// Nothing could be read.
    case nothing
    case nobody(followsSomeone: Bool)
    case posts([PostTile])
  }

  /// What follows the last post.
  public enum More: Equatable, Sendable {
    /// One page is all there is, which needs no end.
    case nothing
    case offered
    case end
  }

  /// What the app does for the feed, away from this screen.
  public struct Exits {
    let askGate: @MainActor () async -> Void
    let log: @MainActor (UUID) -> Void

    /// `askGate` asks the app's root what is unfinished, and `log` opens a run
    /// that is ready to log.
    public init(
      askGate: @escaping @MainActor () async -> Void, log: @escaping @MainActor (UUID) -> Void
    ) {
      self.askGate = askGate
      self.log = log
    }
  }

  private struct Shown {
    var posts: [Post]
    var next: String?
    var pages: Int
    let following: Int
    let units: Units
    let readAt: Date

    mutating func append(_ page: FeedPage) {
      posts += page.posts
      next = page.next
      pages += 1
    }
  }

  public let screen = ScreenID.feed
  /// Why the server's latest is not shown.
  public private(set) var notice: CopyKey?
  /// Counts the reads that failed, so that each is said, even one like the
  /// last.
  public private(set) var failures = 0
  public private(set) var isLoading = false
  /// Show more, which is one attempt at a time.
  public private(set) var paging = ControlModel()
  /// The run whose own page is open.
  public var opened: String?
  /// The page of the website that is open over this screen.
  public var page: WebPage?

  private var shown: Shown?
  private var waiting: ReadyRun?
  private let source: any FeedSource
  private let waitingRuns: any WaitingRunSource
  private let photos: PhotoLoader
  private let clock: any Clock
  private let stale: TimeInterval
  private let exits: Exits

  /// A feed older than `stale` is read again when the runner comes back to it.
  public init(
    source: any FeedSource, waitingRuns: any WaitingRunSource, photos: PhotoLoader,
    clock: any Clock, stale: TimeInterval, exits: Exits
  ) {
    self.source = source
    self.waitingRuns = waitingRuns
    self.photos = photos
    self.clock = clock
    self.stale = stale
    self.exits = exits
  }

  public var content: Content {
    guard let shown else { return notice == nil ? .loading : .nothing }
    if shown.posts.isEmpty {
      return .nobody(followsSomeone: shown.following > 0)
    }
    // Ages are counted from the read, so none changes under the runner.
    return .posts(shown.posts.map { PostTile($0, in: shown.units, at: shown.readAt) })
  }

  public var more: More {
    guard let shown else { return .nothing }
    if shown.next != nil {
      return .offered
    }
    return shown.pages > 1 ? .end : .nothing
  }

  /// "6.2 mi today is ready to log" (iOS-1 item 10g), once the runner's units
  /// are known.
  public var readyToLog: Forms? {
    guard let waiting, let shown else { return nil }
    return CopyKey.readyToLog(waiting.distance, waiting.duration, in: shown.units.distance)
  }

  /// The feed came to the front: the app opened, or its tab did.
  public func appear() async {
    waiting = await waitingRuns.waitingRun()
    if let shown, clock.elapsed(since: shown.readAt) <= stale {
      return
    }
    // As many pages as were shown, so the runner keeps their place.
    await read(pages: shown?.pages ?? 1)
  }

  /// The runner pulled the feed down, pressed Try again, or closed a page of
  /// the website.
  public func refresh() async {
    waiting = await waitingRuns.waitingRun()
    await read(pages: 1)
  }

  public func showMore() async {
    guard let cursor = shown?.next, paging.begin() else { return }
    do {
      let page = try await source.feed(after: cursor)
      // Read again meanwhile, the feed has no place for a page of the old one.
      guard shown?.next == cursor else { return }
      shown?.append(page)
      paging.finish()
    } catch {
      guard shown?.next == cursor else { return }
      guard let failure = ReadFailure(error) else {
        paging.finish()
        return
      }
      paging.fail(because: failure.cause.text)
      await finish(failure)
    }
  }

  public func findARunner() {
    page = .findARunner
  }

  public func logWaitingRun() {
    if let waiting {
      exits.log(waiting.id)
    }
  }

  public func photo(_ address: PhotoAddress) async throws -> Data {
    try await photos.photo(address)
  }

  private func read(pages: Int) async {
    if isLoading {
      return
    }
    isLoading = true
    defer { isLoading = false }
    do {
      shown = try await latest(pages: pages)
      paging = ControlModel()
      notice = nil
    } catch {
      guard let failure = ReadFailure(error) else { return }
      notice = failure.cause
      failures += 1
      await finish(failure)
    }
  }

  private func latest(pages: Int) async throws -> Shown {
    let units = try await source.units()
    let readAt = clock.now()
    let first = try await source.feed(after: nil)
    var shown = Shown(
      posts: first.posts, next: first.next, pages: 1, following: first.following, units: units,
      readAt: readAt
    )
    while shown.pages < pages, let cursor = shown.next {
      try await shown.append(source.feed(after: cursor))
    }
    return shown
  }

  private func finish(_ failure: ReadFailure) async {
    if failure.isUnfinished {
      await exits.askGate()
    }
  }
}
