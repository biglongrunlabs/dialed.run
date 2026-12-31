import Call
import DialedDomain
import DialedPlatform
import Foundation
import Synchronization

/// Answers as told, one answer for each ask, and the last one after that.
final class ToldCalls: CallSource {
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

final class MovingClock: DialedPlatform.Clock {
  private let instant = Mutex(Date(timeIntervalSince1970: 1_797_682_320))

  func now() -> Date {
    instant.withLock(\.self)
  }

  func move(_ seconds: TimeInterval) {
    instant.withLock { $0 += seconds }
  }
}
