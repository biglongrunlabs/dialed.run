@testable import Call
import DialedAPI
import DialedDomain
import DialedPlatform
import Foundation
import Synchronization
import Testing

/// Answers as told, one answer for each ask, and the last one after that.
private final class ToldCalls: CallSource {
  private struct State {
    var asks: [CallAsk] = []
    var answers: [Result<CallAnswer, any Error>] = []
    var during: (@Sendable (CallAsk) async -> Void)?
  }

  private let state = Mutex(State())

  var asks: [CallAsk] {
    state.withLock(\.asks)
  }

  func answer(_ answers: Result<CallAnswer, any Error>...) {
    state.withLock { $0.answers = answers }
  }

  func during(_ work: (@Sendable (CallAsk) async -> Void)?) {
    state.withLock { $0.during = work }
  }

  func call(_ ask: CallAsk) async throws -> CallAnswer {
    let (answer, during) = state.withLock { state in
      state.asks.append(ask)
      let answer = state.answers.count > 1 ? state.answers.removeFirst() : state.answers[0]
      return (answer, state.during)
    }
    await during?(ask)
    return try answer.get()
  }
}

private final class MovingClock: DialedPlatform.Clock {
  private let instant = Mutex(Date(timeIntervalSince1970: 1_797_682_320))

  func now() -> Date {
    instant.withLock(\.self)
  }

  func move(_ seconds: TimeInterval) {
    instant.withLock { $0 += seconds }
  }
}

private func refused(_ code: String) -> APIFailure {
  let body = #"{"code":"\#(code)","status":403,"title":"No"}"#
  return APIFailure(status: 403, contentType: "application/problem+json", body: Data(body.utf8))
}

@MainActor
final class CallModelTests {
  private let source = ToldCalls()
  private let time = MovingClock()
  private var gates = 0

  private func model() -> CallModel {
    CallModel(source: source, clock: time) { [weak self] in self?.gates += 1 }
  }

  private func called(_ call: TheCall = theCall()) async -> CallModel {
    source.answer(.success(.call(call)))
    let model = model()
    await model.appear()
    return model
  }

  @Test func `nothing is known before the first answer`() {
    let model = model()
    #expect(model.screen == .call)
    #expect(model.content == .loading)
    #expect(model.effort == nil)
    #expect(!model.isLoading)
    model.chooseHour()
    #expect(!model.isChoosingHour)
  }

  @Test func `the first ask leaves the hour and the effort to the server`() async {
    let model = await called()
    #expect(source.asks == [CallAsk()])
    #expect(model.content == .call(theCall()))
    #expect(model.effort == .easy)
    #expect(!model.isLoading)
  }

  @Test func `before there is a Call there is a count, and no hour to choose`() async {
    source.answer(.success(.count(toGo)))
    let model = model()
    await model.appear()
    #expect(model.content == .count(toGo))
    #expect(model.effort == nil)
    model.chooseHour()
    #expect(!model.isChoosingHour)
  }

  @Test func `a Call is read again once it is old`() async {
    let model = await called()
    time.move(299)
    await model.appear()
    #expect(source.asks.count == 1)
    time.move(1)
    await model.appear()
    #expect(source.asks.count == 2)
    await model.appear()
    #expect(source.asks.count == 2)
  }

  @Test func `coming back while an ask is on its way asks nothing more`() async {
    source.answer(.success(.call(theCall())))
    let model = model()
    source.during { _ in
      #expect(await model.isLoading)
      await model.appear()
    }
    await model.appear()
    #expect(source.asks.count == 1)
  }

  @Test func `an effort is marked at once, and asked for`() async {
    let model = await called()
    source.answer(.success(.call(theCall(effort: .race))))
    source.during { _ in #expect(await model.effort == .race) }
    await model.pick(.race)
    #expect(source.asks.last == CallAsk(effort: .race))
    #expect(model.content == .call(theCall(effort: .race)))
    // The one already marked asks nothing.
    await model.pick(.race)
    #expect(source.asks.count == 2)
  }

  @Test func `an hour is asked for with the effort that was`() async {
    let model = await called()
    await model.pick(.workout)
    model.chooseHour()
    #expect(model.hourPick == HourPick(sixFifteen, usual: clock(6, 15)))
    #expect(model.isChoosingHour)
    model.hourPick?.choose(clock(18, 30))
    await model.showHour()
    #expect(!model.isChoosingHour)
    // The sheet still draws it as it closes.
    #expect(model.hourPick?.other == clock(18, 30))
    #expect(
      source.asks.last == CallAsk(day: .tomorrow, time: .clock(clock(18, 30)), effort: .workout)
    )
    // With no sheet open there is no hour to show.
    await model.showHour()
    #expect(source.asks.count == 3)
  }

  @Test func `the newest ask wins, whichever answer comes last`() async {
    let model = await called()
    source.answer(
      .success(.call(theCall(effort: .steady))), .success(.call(theCall(effort: .race)))
    )
    source.during { ask in
      if ask.effort == .steady {
        await model.pick(.race)
      }
    }
    await model.pick(.steady)
    #expect(model.content == .call(theCall(effort: .race)))
    #expect(model.effort == .race)
    #expect(!model.isLoading)
  }

  @Test func `an old ask that fails says nothing`() async {
    let model = await called()
    source.answer(.failure(APIFailure.unreachable), .success(.call(theCall(effort: .race))))
    source.during { ask in
      if ask.effort == .steady {
        await model.pick(.race)
      }
    }
    await model.pick(.steady)
    #expect(model.notice == nil)
    #expect(model.failures == 0)
  }

  @Test func `a pick made while another is on its way keeps both`() async {
    let model = await called()
    source.during { ask in
      if ask.day == nil {
        await model.showHour()
      }
    }
    model.chooseHour()
    await model.pick(.race)
    #expect(
      source.asks.last == CallAsk(day: .tomorrow, time: .clock(clock(6, 15)), effort: .race)
    )
    source.during { ask in
      if ask.effort == .race {
        await model.pick(.steady)
      }
    }
    await model.pick(.race)
    #expect(
      source.asks.last == CallAsk(day: .tomorrow, time: .clock(clock(6, 15)), effort: .steady)
    )
  }

  @Test(arguments: [
    (APIFailure.unreachable, "Your connection dropped."),
    (.unreadable(status: 500), "Our end failed.")
  ])
  func `with no Call to show, a failure says why`(failure: APIFailure, cause: String) async {
    source.answer(.failure(failure))
    let model = model()
    await model.appear()
    #expect(model.content == .nothing)
    #expect(model.notice?.text == cause)
    #expect(model.failures == 1)
    #expect(gates == 0)
    source.answer(.success(.count(toGo)))
    await model.reload()
    #expect(model.notice == nil)
    #expect(model.content == .count(toGo))
  }

  @Test func `a pick that fails goes back, and Try again sends it`() async {
    let model = await called()
    source.answer(.failure(APIFailure.unreachable))
    await model.pick(.race)
    #expect(model.content == .call(theCall()))
    #expect(model.effort == .easy)
    #expect(model.notice?.text == "Your connection dropped.")
    source.answer(.success(.call(theCall(effort: .race))))
    await model.reload()
    #expect(source.asks.last == CallAsk(effort: .race))
    #expect(model.notice == nil)
    // What failed is over once something is answered.
    source.answer(.failure(APIFailure.unreachable), .success(.call(theCall())))
    await model.pick(.steady)
    await model.pick(.workout)
    await model.reload()
    #expect(source.asks.suffix(2) == [CallAsk(effort: .workout), CallAsk(effort: .workout)])
  }

  @Test(arguments: [("TERMS_NOT_ACCEPTED", 1), ("ACCOUNT_LEAVING", 1), ("INTERNAL", 0)])
  func `a refusal for something unfinished asks the root`(code: String, times: Int) async {
    source.answer(.failure(refused(code)))
    await model().appear()
    #expect(gates == times)
  }

  @Test func `a cancelled ask says nothing, and is asked again`() async {
    source.answer(.failure(CancellationError()))
    let model = model()
    await model.appear()
    #expect(model.content == .loading)
    #expect(model.failures == 0)
    #expect(!model.isLoading)
    await model.appear()
    #expect(source.asks.count == 2)
  }
}
