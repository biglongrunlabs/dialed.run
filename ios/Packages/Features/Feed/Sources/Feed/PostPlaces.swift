/// Where a post is in the part of the feed that is in view.
public struct PostPlace: Equatable, Sendable {
  let top: Double
  let height: Double
  let window: Double

  public init(top: Double, height: Double, window: Double) {
    self.top = top
    self.height = height
    self.window = window
  }

  var bottom: Double {
    top + height
  }

  /// The share of the way down the post that is as far down the window, by which
  /// a scroll view can put the post back. Nil when the post is out of view, or
  /// as tall as the window, which has no such point.
  var share: Double? {
    guard isInView, height != window else { return nil }
    return top / (window - height)
  }

  public var isInView: Bool {
    bottom > 0 && top < window
  }

  /// How much of the window it fills.
  var filled: Double {
    max(0, min(bottom, window) - max(top, 0))
  }
}

/// Where the posts are, so that the one being read can stay there when runs go
/// in over it. A lazy stack only guesses the height of a post it has not drawn,
/// and `scrollPosition` keeps the post's id but not always its place. Nothing
/// is drawn from this, so it is not observed.
@MainActor
public final class PostPlaces {
  /// A post to put back, and the share of the way down it to put it back by.
  public struct Held: Equatable, Sendable {
    public let id: String
    public let share: Double
    let top: Double
  }

  /// How many times a post that did not land in its place is put back again.
  private static let tries = 3
  /// How far off is still in place, in points. Places are rounded to the pixel.
  private static let slack = 1.5

  /// Whether the feed is moving, by a finger or after one.
  public var isMoving = false {
    didSet {
      if isMoving {
        keeping?.cancel()
      }
    }
  }

  private var latest: [String: PostPlace] = [:]
  /// Where they were before the change now being drawn. SwiftUI may say where a
  /// post has moved to before it says what moved it, so an answer from the
  /// latest places would keep the post where it was moved to.
  private var settled: [String: PostPlace] = [:]
  private var isSettling = false
  private var keeping: Task<Void, Never>?

  public init() {}

  /// A nil place is a post that is no longer drawn.
  public func put(_ id: String, at place: PostPlace?) {
    latest[id] = place
    guard !isSettling else { return }
    isSettling = true
    // It runs once the change has been drawn and answered.
    Task {
      settled = latest
      isSettling = false
    }
  }

  /// The post to put back when the posts over it are not the ones that were.
  public func held(from old: [String], to new: [String]) -> Held? {
    guard
      let held = held(among: old), new.contains(held.id),
      old.prefix(while: { $0 != held.id }) != new.prefix(while: { $0 != held.id })
    else { return nil }
    return held
  }

  /// Puts the post back, and again if it did not land in its place: a lazy
  /// stack finds a post by the heights it guesses. It leaves the feed alone once
  /// the runner moves it. `drawn` waits until a scroll has been drawn.
  @discardableResult
  public func keep(
    _ held: Held,
    drawn: @escaping @MainActor () async -> Void = { try? await Task.sleep(for: .milliseconds(50)) },
    scroll: @escaping @MainActor () -> Void
  ) -> Task<Void, Never> {
    keeping?.cancel()
    scroll()
    let task = Task {
      for _ in 0 ..< Self.tries {
        await drawn()
        guard !Task.isCancelled, !isMoving, !isInPlace(held) else { return }
        scroll()
      }
    }
    keeping = task
    return task
  }

  private func isInPlace(_ held: Held) -> Bool {
    guard let place = latest[held.id] else { return false }
    return abs(place.top - held.top) <= Self.slack
  }

  /// The post being read: the first whose top is in view, or else the first in
  /// view.
  private func held(among posts: [String]) -> Held? {
    let inView = drawnTogether(posts).compactMap { id, place in
      place.share.map { Held(id: id, share: $0, top: place.top) }
    }
    return inView.first { $0.top >= 0 } ?? inView.first
  }

  /// The posts that fill most of the window, each straight under the one before.
  /// A place left over from before the feed was scrolled is not among them.
  private func drawnTogether(_ posts: [String]) -> [(id: String, place: PostPlace)] {
    var groups: [[(id: String, place: PostPlace)]] = []
    var above: PostPlace?
    for id in posts {
      let place = settled[id]
      if let place {
        if let above, abs(above.bottom - place.top) <= Self.slack {
          groups[groups.count - 1].append((id, place))
        } else {
          groups.append([(id, place)])
        }
      }
      above = place
    }
    let filled = groups.map { $0.reduce(0) { $0 + $1.place.filled } }
    return zip(groups, filled).max { $0.1 < $1.1 }?.0 ?? []
  }
}
