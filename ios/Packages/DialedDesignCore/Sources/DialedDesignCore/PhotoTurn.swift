/// Which photo to show once the list of them has changed under the viewer.
public enum PhotoTurn {
  /// The one `shown`, while it is there. After it, the one now in its place
  /// `among` those there before, or the new last. Nothing when none is left.
  public static func shown<ID: Equatable>(
    _ shown: ID?, among before: [ID], now: [ID]
  ) -> ID? {
    if let shown, now.contains(shown) {
      return shown
    }
    let place = before.firstIndex { $0 == shown } ?? 0
    return now.indices.contains(place) ? now[place] : now.last
  }
}
