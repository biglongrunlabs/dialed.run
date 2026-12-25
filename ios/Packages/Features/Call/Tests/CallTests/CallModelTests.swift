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
    var holds: [AsyncStream<Void>] = []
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

  /// Keeps the next asks on their way, one stream for each, until it ends.
  func hold(_ holds: AsyncStream<Void>...) {
    state.withLock { $0.holds = holds }
  }

  func hasAsked(_ times: Int) async {
    while asks.count < times {
      await Task.yield()
    }
  }

  func call(_ ask: CallAsk) async throws -> CallAnswer {
    let (answer, during, hold) = state.withLock { state in
      state.asks.append(ask)
      let answer = state.answers.count > 1 ? state.answers.removeFirst() : state.answers[0]
      return (answer, state.during, state.holds.isEmpty ? nil : state.holds.removeFirst())
    }
    if let hold {
      for await _ in hold {}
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
  /// The clock starts at 6:12 AM there.
  private static let chicago = TimeZone(identifier: "America/Chicago") ?? .gmt

  private let source = ToldCalls()
  private let time = MovingClock()
  private var gates = 0

  private func model() -> CallModel {
    CallModel(source: source, clock: time, zone: Self.chicago) { [weak self] in self?.gates += 1 }
  }

  private func called(_ call: TheCall = theCall()) async -> CallModel {
    source.answer(.success(.call(call)))
    let model = model()
    await model.appear(pagesClosed: 0)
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
    await model.appear(pagesClosed: 0)
    #expect(model.content == .count(toGo))
    #expect(model.effort == nil)
    model.chooseHour()
    #expect(!model.isChoosingHour)
  }

  @Test func `a Call is read again once it is old`() async {
    let model = await called()
    time.move(299)
    await model.appear(pagesClosed: 0)
    #expect(source.asks.count == 1)
    time.move(1)
    await model.appear(pagesClosed: 0)
    #expect(source.asks.count == 2)
    await model.appear(pagesClosed: 0)
    #expect(source.asks.count == 2)
  }

  @Test func `a page put away has the count asked for again, once`() async {
    source.answer(.success(.count(toGo)), .success(.call(theCall())))
    let model = model()
    await model.appear(pagesClosed: 0)
    #expect(model.content == .count(toGo))
    await model.appear(pagesClosed: 1)
    #expect(model.content == .call(theCall()))
    await model.appear(pagesClosed: 1)
    #expect(source.asks.count == 2)
  }

  @Test func `a page put away while an ask is on its way asks again, with its pick`() async {
    let model = await called()
    let later = theCall(CallHour(day: .today, time: clock(6), isUTC: false), effort: .race)
    source.answer(.success(.call(theCall(effort: .race))), .success(.call(later)))
    source.during { [source] _ in
      if source.asks.count == 2 {
        await model.appear(pagesClosed: 1)
      }
    }
    await model.pick(.race)
    #expect(source.asks.suffix(2) == [CallAsk(effort: .race), CallAsk(effort: .race)])
    #expect(model.content == .call(later))
  }

  @Test func `coming back while an ask is on its way asks nothing more`() async {
    source.answer(.success(.call(theCall())))
    let model = model()
    source.during { _ in
      #expect(await model.isLoading)
      await model.appear(pagesClosed: 0)
    }
    await model.appear(pagesClosed: 0)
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

  @Test func `a day picked is the runner's until it is over, and then the hour's next`() async {
    let model = await called()
    model.chooseHour()
    model.hourPick?.choose(clock(5, 30))
    await model.showHour()
    // A minute before midnight.
    time.move(17 * 3600 + 47 * 60)
    await model.reload()
    #expect(source.asks.last == CallAsk(day: .tomorrow, time: .clock(clock(5, 30))))
    // A minute to five.
    time.move(5 * 3600)
    await model.appear(pagesClosed: 0)
    #expect(source.asks.last == CallAsk(time: .clock(clock(5, 30))))
    // An hour picked on the new day is that day's again.
    model.chooseHour()
    model.hourPick?.choose(.today)
    await model.showHour()
    #expect(source.asks.last == CallAsk(day: .today, time: .clock(clock(6, 15))))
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

  @Test(arguments: [APIFailure.unreachable, CancellationError()] as [any Error])
  func `an ask that ends badly leaves alone a newer one for the same`(error: any Error) async {
    source.answer(.failure(error), .success(.call(theCall())))
    let (olderHold, letOlderEnd) = AsyncStream.makeStream(of: Void.self)
    let (newerHold, letNewerEnd) = AsyncStream.makeStream(of: Void.self)
    source.hold(olderHold, newerHold)
    let model = model()
    let older = Task { await model.appear(pagesClosed: 0) }
    await source.hasAsked(1)
    let newer = Task { await model.reload() }
    await source.hasAsked(2)
    letOlderEnd.finish()
    await older.value
    #expect(model.isLoading)
    #expect(model.notice == nil)
    letNewerEnd.finish()
    await newer.value
    #expect(source.asks == [CallAsk(), CallAsk()])
    #expect(model.content == .call(theCall()))
    #expect(model.failures == 0)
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
    await model.appear(pagesClosed: 0)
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
    await model().appear(pagesClosed: 0)
    #expect(gates == times)
  }

  @Test func `a cancelled ask says nothing, and is asked again`() async {
    source.answer(.failure(CancellationError()))
    let model = model()
    await model.appear(pagesClosed: 0)
    #expect(model.content == .loading)
    #expect(model.failures == 0)
    #expect(!model.isLoading)
    await model.appear(pagesClosed: 0)
    #expect(source.asks.count == 2)
  }
}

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
