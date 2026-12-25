import DialedDesignCore
import Testing

struct RangeTrackTests {
  private let track = RangeTrack(30 ... 60, width: 300)

  @Test func `a thumb sits where its number is`() {
    let places = track.places(of: 35 ... 50)
    #expect(places.low == 50 && places.high == 200)
    #expect(track.value(at: 50) == 35 && track.value(at: 54) == 35 && track.value(at: 56) == 36)
  }

  @Test func `past an end is the end`() {
    #expect(track.value(at: -20) == 30)
    #expect(track.value(at: 400) == 60)
    #expect(RangeTrack(30 ... 60, width: 0).value(at: 10) == 30)
  }

  @Test(arguments: [
    (45 ... 45, 136.0), (30 ... 30, 0), (60 ... 60, 272), (30 ... 31, 0), (59 ... 60, 272)
  ])
  func `thumbs too close step apart, inside the track`(picked: ClosedRange<Int>, low: Double) {
    let places = track.places(of: picked)
    #expect(places.low == low && places.high == low + RangeTrack.gap)
  }

  @Test(arguments: [(40 ... 80, 100.0, 300.0), (5 ... 20, 0, 28), (70 ... 80, 272, 300), (5 ... 80, 0, 300)])
  func `a number the track no longer reaches sits at its end`(
    picked: ClosedRange<Int>, low: Double, high: Double
  ) {
    let places = track.places(of: picked)
    #expect(places.low == low && places.high == high)
  }

  @Test func `a closet of one degree has both ends of the track`() {
    let one = RangeTrack(40 ... 40, width: 300)
    #expect(one.places(of: 40 ... 40).low == 0)
    #expect(one.value(at: 300) == 40)
  }

  @Test func `a thumb stops at the other, and at its end`() {
    let picked = 35 ... 50
    #expect(track.moving(.low, to: 40, of: picked) == 40 ... 50)
    #expect(track.moving(.low, to: 55, of: picked) == 50 ... 50)
    #expect(track.moving(.low, to: 10, of: picked) == 30 ... 50)
    #expect(track.moving(.high, to: 40, of: picked) == 35 ... 40)
    #expect(track.moving(.high, to: 20, of: picked) == 35 ... 35)
    #expect(track.moving(.high, to: 90, of: picked) == 35 ... 60)
  }

  @Test func `a drag moves the thumb it starts nearest to`() {
    #expect(track.nearest(to: 60, of: 35 ... 50) == .low)
    #expect(track.nearest(to: 190, of: 35 ... 50) == .high)
    #expect(track.nearest(to: 100, of: 45 ... 45) == .low)
    #expect(track.nearest(to: 200, of: 45 ... 45) == .high)
  }
}
