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
    let openTheCall: @MainActor () -> Void

    /// `askGate` asks the app's root what is unfinished, `log` opens a run that
    /// is ready to log, and `openTheCall` goes to its tab.
    public init(
      askGate: @escaping @MainActor () async -> Void, log: @escaping @MainActor (UUID) -> Void,
      openTheCall: @escaping @MainActor () -> Void
    ) {
      self.askGate = askGate
      self.log = log
      self.openTheCall = openTheCall
    }
  }

  /// How much of the feed a read asks for.
  private enum Pages {
    case first
    /// As many as are on screen, so the runner keeps their place.
    case asShown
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
  /// Where the notice is drawn, which may be later than it comes.
  public let noticePlace = NoticePlace<FeedNotice?>(nil, isInView: true)
  /// Counts the reads that failed, so that each is said, even one like the
  /// last.
  public private(set) var failures = 0
  /// Counts the reads that worked. A photo that failed is asked for again after
  /// each.
  public private(set) var reads = 0
  /// Show more, which is one attempt at a time.
  public private(set) var paging = ControlModel() {
    didSet { pagingPlace.latest = paging }
  }

  /// Show more as it is drawn, under the last post.
  public let pagingPlace = NoticePlace(ControlModel(), isInView: false)
  public let conditions: ConditionsModel
  /// Whether the feed is scrolled to its top, where new runs are shown. Below
  /// it, they go in over what the runner is reading, and a line that comes is
  /// dropped.
  public var isAtTop = true
  /// The run whose own page is open.
  public var opened: String?
  /// The page of the website that is open over this screen.
  public var page: WebPage?
  /// The page of the website that is open for one run.
  public var runPage: RunWebPage?

  private var foundLine: ConditionsLine?
  private var picked: FeedTab?
  private var shown: Shown?
  private let turns = ReadTurns()
  /// Whether the next read is one the runner pulled the feed down for.
  private var isPull = false
  private var waiting: ReadyRun?
  /// The photos the runner pulled the feed down over, which a copy on the
  /// phone does not answer for.
  private var pulled: Set<PhotoAddress> = []
  private let source: any FeedSource
  private let waitingRuns: any WaitingRunSource
  private let photos: PhotoLoader
  private let clock: any Clock
  private let stale: TimeInterval
  private let exits: Exits

  /// A feed older than `stale` is read again when the runner comes back to it.
  public init(
    source: any FeedSource & ConditionsSource, waitingRuns: any WaitingRunSource, photos: PhotoLoader,
    clock: any Clock, stale: TimeInterval, exits: Exits
  ) {
    self.source = source
    self.waitingRuns = waitingRuns
    self.photos = photos
    self.clock = clock
    self.stale = stale
    self.exits = exits
    conditions = ConditionsModel(source: source, clock: clock, stale: stale, askGate: exits.askGate)
  }

  /// A runner who follows nobody starts on Your conditions. Once they have
  /// picked, their pick holds.
  public var tab: FeedTab {
    get { picked ?? (shown?.following == 0 ? .conditions : .following) }
    set { picked = newValue }
  }

  /// How many ran in the weather at the runner's saved place. It is over the
  /// posts, and not there without any.
  public var line: ConditionsLine? {
    shown?.posts.isEmpty == false ? foundLine : nil
  }

  public var isLoading: Bool {
    turns.isReading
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
    await readWaitingRun()
    if await turns.wasRead() {
      return
    }
    if let shown, !turns.isOwed, clock.elapsed(since: shown.readAt) <= stale {
      return
    }
    await turns.read(read)
    await readLine()
  }

  /// A look at Apple Health ended, which may have found a run or lost one.
  public func readWaitingRun() async {
    waiting = await waitingRuns.waitingRun()
  }

  /// The runner pressed Try again, or closed a page of the website. A read
  /// that began before that may miss what they did there, so it is made again.
  public func reload() async {
    await readWaitingRun()
    await turns.read(read)
    await readBeside()
  }

  /// The runner pulled the feed down.
  public func refresh() async {
    await readWaitingRun()
    isPull = true
    await turns.read(read)
    await readBeside()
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

  /// What the post's menu offers, on the website.
  public func openAction(of tile: PostTile) {
    runPage = tile.action.page(of: tile.id)
  }

  /// The website saves a city until the app does.
  public func setCity() {
    page = .howYouRun
  }

  public func openTheCall() {
    exits.openTheCall()
  }

  public func logWaitingRun() {
    if let waiting {
      exits.log(waiting.id)
    }
  }

  public func photo(_ address: PhotoAddress) async throws -> Data {
    let bytes = try await photos.photo(address, again: pulled.contains(address))
    pulled.remove(address)
    return bytes
  }

  /// False when it was called off.
  private func read() async -> Bool {
    let pages = isPull ? Pages.first : .asShown
    isPull = false
    do {
      let latest = try await latest(pages)
      if pages == .first {
        pulled = Set(latest.posts.compactMap(\.firstPhoto))
      }
      shown = latest
      reads += 1
      paging = ControlModel()
      notice = nil
      noticePlace.latest = nil
    } catch {
      guard let failure = ReadFailure(error) else {
        isPull = isPull || pages == .first
        return false
      }
      notice = failure.cause
      failures += 1
      noticePlace.latest = .init(cause: failure.cause, failures: failures)
      await finish(failure)
    }
    return true
  }

  /// What is read with the posts, once the runner asked for all of it.
  private func readBeside() async {
    if tab == .conditions {
      await conditions.refresh()
    } else {
      conditions.readOnNextVisit()
    }
    await readLine()
  }

  /// It is extra, so a failure leaves the feed as it is and is not said.
  private func readLine() async {
    guard let unit = shown?.units.temperature, notice == nil else { return }
    do {
      let worn = try await source.savedWornNow()
      if isAtTop {
        foundLine = worn.flatMap { ConditionsLine($0, in: unit) }
      }
    } catch {
      return
    }
  }

  private func latest(_ pages: Pages) async throws -> Shown {
    let units = try await source.units()
    let readAt = clock.now()
    let first = try await source.feed(after: nil)
    var shown = Shown(
      posts: first.posts, next: first.next, pages: 1, following: first.following, units: units,
      readAt: readAt
    )
    // The runner may press Show more meanwhile, so the pages are counted at the
    // end of each read and not before the first.
    while pages == .asShown, shown.pages < self.shown?.pages ?? 1, let cursor = shown.next {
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
