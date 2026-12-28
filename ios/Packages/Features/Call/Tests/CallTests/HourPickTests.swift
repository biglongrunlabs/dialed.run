@testable import Call
import DialedDomain
import Testing

struct HourPickTests {
  private func today(at time: ClockTime) -> CallHour {
    CallHour(day: .today, time: time, isUTC: false)
  }

  @Test func `it opens on the usual start when that is the hour shown`() {
    let pick = HourPick(sixFifteen, usual: clock(6, 15))
    #expect(pick.day == .tomorrow)
    #expect(pick.row == .usual)
    #expect(pick.rows == [.usual, .now, .other])
    #expect(pick.time == .clock(clock(6, 15)))
  }

  @Test func `any other hour is the other time`() {
    let pick = HourPick(sixFifteen, usual: clock(7))
    #expect(pick.row == .other)
    #expect(pick.other == clock(6, 15))
    #expect(pick.time == .clock(clock(6, 15)))
  }

  @Test(arguments: [
    (CallDay.today, CallAsk.Time?.some(.now), HourPick.Row.now),
    (.today, .clock(clock(9, 30)), .other), (.today, nil, .other), (.tomorrow, .now, .other)
  ])
  func `a Call asked for now opens on Now, today`(
    day: CallDay, asked: CallAsk.Time?, row: HourPick.Row
  ) {
    let shown = CallHour(day: day, time: clock(9, 30), isUTC: false)
    #expect(HourPick(shown, usual: clock(6, 15), asked: asked).row == row)
  }

  @Test func `now is Now also at the usual start`() {
    let pick = HourPick(today(at: clock(6, 15)), usual: clock(6, 15), asked: .now)
    #expect(pick.row == .now)
  }

  @Test func `a runner with no runs has no usual start`() {
    let pick = HourPick(sixFifteen, usual: nil)
    #expect(pick.rows == [.now, .other])
    #expect(pick.row == .other)
  }

  @Test func `a usual start that isn't there is the other time`() {
    var pick = HourPick(sixFifteen, usual: nil)
    pick.choose(HourPick.Row.usual)
    #expect(pick.time == .clock(clock(6, 15)))
  }

  @Test(arguments: [(2, 4), (4, 4), (13, 13), (22, 22), (23, 22)])
  func `the other time is held to the first and last there are`(shown: Int, held: Int) {
    #expect(HourPick(today(at: clock(shown)), usual: nil).other == clock(held))
  }

  @Test func `now is today's only`() {
    var pick = HourPick(sixFifteen, usual: clock(6, 15))
    #expect(!pick.isOffered(.now))
    #expect(pick.isOffered(.usual))
    #expect(pick.isOffered(.other))
    pick.choose(CallDay.today)
    #expect(pick.isOffered(.now))
    #expect(pick.row == .usual)
  }

  @Test(arguments: [
    (ClockTime?.some(clock(6, 15)), HourPick.Row.usual), (nil, .other)
  ])
  func `tomorrow has no now, so the usual start or another time takes its place`(
    usual: ClockTime?, row: HourPick.Row
  ) {
    var pick = HourPick(today(at: clock(9)), usual: usual)
    pick.choose(HourPick.Row.now)
    #expect(pick.time == .now)
    pick.choose(CallDay.tomorrow)
    #expect(pick.row == row)
  }

  @Test func `the other time is kept while another row is chosen`() {
    var pick = HourPick(sixFifteen, usual: clock(6, 15))
    pick.choose(clock(18, 30))
    #expect(pick.row == .other)
    pick.choose(HourPick.Row.usual)
    #expect(pick.time == .clock(clock(6, 15)))
    pick.choose(HourPick.Row.other)
    #expect(pick.time == .clock(clock(18, 30)))
  }
}
