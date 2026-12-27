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

  /// The share of the way down the post that is as far down the window, by which
  /// a scroll view can put the post back. Nil when the post is out of view, or
  /// as tall as the window, which has no such point.
  var share: Double? {
    guard top + height > 0, top < window, height != window else { return nil }
    return top / (window - height)
  }
}

/// Where the posts are, so that the one being read can stay there when what is
/// over it changes. A lazy stack only guesses the height of a post it has not
/// drawn, and `scrollPosition` keeps the post's id but not always its place.
/// Nothing is drawn from this, so it is not observed.
@MainActor
public final class PostPlaces {
  /// A post to put back, and the share of the way down it to put it back by.
  public struct Held: Equatable, Sendable {
    public let id: String
    public let share: Double

    public init(id: String, share: Double) {
      self.id = id
      self.share = share
    }
  }

  private var latest: [String: PostPlace] = [:]
  /// Where they were before the change now being drawn. SwiftUI may say where a
  /// post has moved to before it says what moved it, so an answer from the
  /// latest places would keep the post where it was moved to.
  private var settled: [String: PostPlace] = [:]
  private var isSettling = false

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

  /// The post being read: the first whose top is in view, or else the first in
  /// view.
  public func held(among posts: [String]) -> Held? {
    let inView = posts.compactMap { id in
      settled[id].flatMap { place in place.share.map { (top: place.top, held: Held(id: id, share: $0)) } }
    }
    return (inView.first { $0.top >= 0 } ?? inView.first)?.held
  }
}
