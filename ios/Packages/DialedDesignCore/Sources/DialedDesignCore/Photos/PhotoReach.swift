/// How far a photo's slot is from what the scroll view shows. The gap between
/// near and far keeps a slot at an edge from asking for its picture and letting
/// it go by turns.
public enum PhotoReach: Equatable, Sendable {
  /// In view, or within a screen of it: its picture is wanted.
  case near
  /// Its picture stays as it is.
  case between
  /// More than two screens away: its picture is let go.
  case far

  /// `top` and `bottom` are the edges of what is shown, measured down from the
  /// top of a slot that is `height` tall.
  public init(height: Double, top: Double, bottom: Double) {
    let away = max(top - height, -bottom)
    let screen = bottom - top
    self = away <= screen ? .near : away <= 2 * screen ? .between : .far
  }
}
