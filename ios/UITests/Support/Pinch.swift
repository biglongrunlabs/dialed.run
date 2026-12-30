import XCTest

@MainActor
extension XCUIElement {
  /// Pinches this to `scale` times its size, over `duration` seconds.
  /// XCTest takes a speed, and a pinch lasts its scale over that speed. So the
  /// call does not say that a small scale is over in two frames, which a slow
  /// machine does not take for a pinch.
  func pinch(to scale: CGFloat, lasting duration: TimeInterval) {
    let speed = scale / duration
    pinch(withScale: scale, velocity: scale < 1 ? -speed : speed)
  }
}
