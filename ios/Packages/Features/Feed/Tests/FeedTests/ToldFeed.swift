import DialedAPI
import DialedDomain
import DialedMedia
import Feed
import Foundation
import Synchronization

/// Answers as told, for the feed, its photos and the run that is waiting.
final class ToldFeed: FeedSource, PhotoSource, WaitingRunSource {
  private struct State {
    var pages: [String?: FeedPage] = [:]
    var failure: (any Error)?
    var asked: [String?] = []
    var during: (@Sendable () async -> Void)?
    var waiting: ReadyRun?
    var photos = 0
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
