import SwiftUI

/// Where a post is in the part of the feed that is in view.
nonisolated struct PostPlace: Equatable {
  let top: CGFloat
  let height: CGFloat
  let window: CGFloat

  /// The point that is as far down the post as it is down the window, by which
  /// a scroll view can put the post back. Nil when the post is out of view, or
  /// as tall as the window, which has no such point.
  var anchor: UnitPoint? {
    guard top + height > 0, top < window, height != window else { return nil }
    return UnitPoint(x: 0, y: top / (window - height))
  }
}

nonisolated extension PostPlace {
  /// Nil outside a scroll view.
  init?(_ post: GeometryProxy) {
    guard let window = post.bounds(of: .scrollView) else { return nil }
    self.init(top: -window.minY, height: post.size.height, window: window.height)
  }
}

/// Where the posts are, so that the one being read can stay there while runs go
/// in over it. A lazy stack only guesses the height of a post it has not drawn,
/// and `scrollPosition` keeps the post's id but not always its place. Nothing
/// is drawn from this, so it is not observed.
@MainActor
final class PostPlaces {
  private var places: [String: PostPlace] = [:]

  subscript(id: String) -> PostPlace? {
    get { places[id] }
    set { places[id] = newValue }
  }

  /// The post to put back, and how, when the posts over it are not the ones
  /// that were.
  func held(from old: [String], to new: [String]) -> (id: String, anchor: UnitPoint)? {
    guard
      let held = held(among: old), new.contains(held.id),
      old.prefix(while: { $0 != held.id }) != new.prefix(while: { $0 != held.id })
    else { return nil }
    return held
  }

  /// The post being read, and how to put it back: the first whose top is in
  /// view, or else the first in view.
  func held(among posts: [String]) -> (id: String, anchor: UnitPoint)? {
    let inView = posts.filter { places[$0]?.anchor != nil }
    guard
      let id = inView.first(where: { (places[$0]?.top ?? -1) >= 0 }) ?? inView.first,
      let anchor = places[id]?.anchor
    else { return nil }
    return (id, anchor)
  }
}
