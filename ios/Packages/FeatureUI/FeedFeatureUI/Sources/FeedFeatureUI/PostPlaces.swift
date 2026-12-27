import Feed
import SwiftUI

nonisolated extension PostPlace {
  /// Nil outside a scroll view.
  init?(_ post: GeometryProxy) {
    guard let window = post.bounds(of: .scrollView) else { return nil }
    self.init(top: -window.minY, height: post.size.height, window: window.height)
  }
}

extension PostPlaces.Held {
  var anchor: UnitPoint {
    UnitPoint(x: 0, y: share)
  }
}
