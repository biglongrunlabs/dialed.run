import DialedDesignCore
import Testing

/// A slot 100 tall, and a screen of 800.
struct PhotoReachTests {
  @Test(arguments: [
    (-350.0, PhotoReach.near), // in view
    (-800, .near), // just under the screen
    (-1600, .near), // a screen below
    (-1601, .between),
    (-2400, .between), // two screens below
    (-2401, .far)
  ])
  func `a slot further down`(top: Double, reach: PhotoReach) {
    #expect(PhotoReach(height: 100, top: top, bottom: top + 800) == reach)
  }

  @Test(arguments: [
    (100.0, PhotoReach.near), // just over the screen
    (900, .near), // a screen above
    (901, .between),
    (1700, .between), // two screens above
    (1701, .far)
  ])
  func `a slot further up`(top: Double, reach: PhotoReach) {
    #expect(PhotoReach(height: 100, top: top, bottom: top + 800) == reach)
  }

  @Test func `one with no scroll view round it is near`() {
    #expect(PhotoReach(height: 100, top: 0, bottom: 100) == .near)
  }
}
