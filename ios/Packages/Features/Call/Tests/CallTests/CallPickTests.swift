@testable import Call
import DialedAPI
import DialedDomain
import Foundation
import Testing

/// Which new Calls are said: the ones the runner asked for.
@MainActor
struct CallPickTests {
  private let source = ToldCalls()
  private let time = MovingClock()

  private func called() async -> CallModel {
    source.answer(.success(.call(theCall())))
    let model = CallModel(source: source, clock: time, zone: .gmt) {}
    await model.appear(pagesClosed: 0)
    return model
  }

  @Test func `a Call that came for a pick is counted, and one read again is not`() async {
    let model = await called()
    #expect(model.picksAnswered == 0)
    await model.pick(.race)
    #expect(model.picksAnswered == 1)
    await model.reload()
    #expect(model.picksAnswered == 1)
    model.chooseHour()
    await model.showHour()
    #expect(model.picksAnswered == 2)
    time.move(300)
    await model.appear(pagesClosed: 0)
    #expect(source.asks.count == 5)
    #expect(model.picksAnswered == 2)
  }

  @Test func `the sheet opens on Now again after a Call for now`() async {
    let model = await called()
    model.chooseHour()
    model.hourPick?.choose(CallDay.today)
    model.hourPick?.choose(HourPick.Row.now)
    let shown = CallHour(day: .today, time: clock(9, 30), isUTC: false)
    source.answer(.success(.call(theCall(shown))))
    await model.showHour()
    model.chooseHour()
    #expect(model.hourPick?.row == .now)
    await model.showHour()
    #expect(source.asks.last == CallAsk(day: .today, time: .now))
  }

  @Test func `a pick that was called off when it was asked again is sent on the next visit`() async {
    let model = await called()
    let race = theCall(effort: .race)
    source.answer(.success(.call(race)), .failure(CancellationError()), .success(.call(race)))
    source.during { [source] _ in
      if source.asks.count == 2 {
        await model.appear(pagesClosed: 1)
      }
    }
    await model.pick(.race)
    #expect(model.effort == .race)
    #expect(model.picksAnswered == 0)
    await model.appear(pagesClosed: 1)
    #expect(source.asks.last == CallAsk(effort: .race))
    #expect(model.content == .call(race))
    #expect(model.picksAnswered == 1)
    await model.appear(pagesClosed: 1)
    #expect(source.asks.count == 4)
  }

  @Test func `a pick that failed is counted once Try again brings its Call`() async {
    let model = await called()
    source.answer(.failure(APIFailure.unreachable), .success(.call(theCall(effort: .race))))
    await model.pick(.race)
    #expect(model.picksAnswered == 0)
    await model.reload()
    #expect(model.content == .call(theCall(effort: .race)))
    #expect(model.picksAnswered == 1)
  }
}
