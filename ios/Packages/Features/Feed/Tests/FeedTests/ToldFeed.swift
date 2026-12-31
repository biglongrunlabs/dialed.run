import DialedAPI
import DialedDomain
import DialedMedia
import Feed
import Foundation
import Synchronization

/// Answers as told, for the feed, its photos and the run that is waiting.
final class ToldFeed: ConditionsSource, FeedSource, PhotoSource, WaitingRunSource {
  private struct State {
    var pages: [String?: FeedPage] = [:]
    var failure: (any Error)?
    var asked: [String?] = []
    var during: (@Sendable () async -> Void)?
    var waiting: ReadyRun?
    var photos = 0
    var place: Result<FeedPlace, any Error> = .success(FeedPlace(spot: nil, city: nil))
    var worn: Result<WornNow?, any Error> = .success(nil)
    var saved: Result<WornNow?, any Error> = .success(nil)
    var spots: [Spot] = []
    var places = 0
  }

  private let state = Mutex(State())

  /// The cursor of each page asked for, in order.
  var asked: [String?] {
    state.withLock(\.asked)
  }

  /// How many times a photo was asked for.
  var photos: Int {
    state.withLock(\.photos)
  }

  func answer(_ page: FeedPage, after cursor: String? = nil) {
    state.withLock {
      $0.pages[cursor] = page
      $0.failure = nil
    }
  }

  func fail(_ failure: any Error) {
    state.withLock { $0.failure = failure }
  }

  /// Runs `work` once, while the next page is on its way.
  func during(_ work: @escaping @Sendable () async -> Void) {
    state.withLock { $0.during = work }
  }

  /// Starts `work` while the next page is on its way, and lets it get as far as
  /// it can before the page comes. The task ends when `work` does.
  func meanwhile(_ work: @escaping @MainActor () async -> Void) -> Task<Void, Never> {
    let (begun, begin) = AsyncStream.makeStream(of: Void.self)
    during {
      begin.finish()
      for _ in 0 ..< 100 {
        await Task.yield()
      }
    }
    return Task {
      for await _ in begun {}
      await work()
    }
  }

  func wait(for run: ReadyRun?) {
    state.withLock { $0.waiting = run }
  }

  func feed(after cursor: String?) async throws -> FeedPage {
    let during = state.withLock { state in
      state.asked.append(cursor)
      defer { state.during = nil }
      return state.during
    }
    await during?()
    return try state.withLock { state in
      if let failure = state.failure {
        throw failure
      }
      guard let page = state.pages[cursor] else { throw APIFailure.unreadable(status: 404) }
      return page
    }
  }

  /// Each place whose weather was asked for, in order.
  var spots: [Spot] {
    state.withLock(\.spots)
  }

  /// How many times the runner's place was asked for.
  var places: Int {
    state.withLock(\.places)
  }

  func place(_ place: Result<FeedPlace, any Error>) {
    state.withLock { $0.place = place }
  }

  func worn(_ worn: Result<WornNow?, any Error>) {
    state.withLock { $0.worn = worn }
  }

  func saved(_ worn: Result<WornNow?, any Error>) {
    state.withLock { $0.saved = worn }
  }

  func feedPlace() async throws -> FeedPlace {
    let during = state.withLock { state in
      state.places += 1
      defer { state.during = nil }
      return state.during
    }
    await during?()
    return try state.withLock(\.place).get()
  }

  func wornNow(at spot: Spot) async throws -> WornNow? {
    try state.withLock { state in
      state.spots.append(spot)
      return try state.worn.get()
    }
  }

  func savedWornNow() async throws -> WornNow? {
    try state.withLock(\.saved).get()
  }

  func units() async throws -> Units {
    Units(temperature: .fahrenheit, distance: .miles)
  }

  func bytes(of address: PhotoAddress) async throws -> Data {
    state.withLock { $0.photos += 1 }
    return Data("\(address)".utf8)
  }

  func waitingRun() async -> ReadyRun? {
    state.withLock(\.waiting)
  }
}

/// Tuesday 2026-12-22, 6:04 AM in Chicago.
let runStart = Date(timeIntervalSince1970: 1_797_941_040)

/// 44° and damp, in a band from 41 to 47.
func worn(days: Int = 3, matched: WornNow.Matched? = nil) -> WornNow {
  WornNow(
    feels: Temperature(celsius: 6.5),
    range: TemperatureRange(low: Temperature(celsius: 5), high: Temperature(celsius: 8.5)),
    precipitation: .damp, days: days, matched: matched
  )
}

func post(
  _ id: String = "1", handle: String? = "dana_k", isOwn: Bool = false, isIndoor: Bool = false,
  device: String? = nil, conditions: Post.Conditions? = nil, verdict: Verdict? = nil,
  photos: [String] = [], isUnderReview: Bool = false
) -> Post {
  Post(
    id: id, handle: handle, isOwn: isOwn,
    day: RunDay(startedAt: runStart, observedZone: "America/Chicago", runnerZone: nil),
    distance: Distance(metres: 13035.65), isIndoor: isIndoor, device: device,
    conditions: conditions, verdict: verdict, photos: photos, isUnderReview: isUnderReview
  )
}

func page(_ ids: String..., next: String? = nil, following: Int = 2) -> FeedPage {
  FeedPage(posts: ids.map { post($0) }, next: next, following: following)
}
