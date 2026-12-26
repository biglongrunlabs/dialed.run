public import DialedDomain
public import DialedPlatform
public import Foundation
public import Observation
import DialedAPI
import DialedDesignCore

/// The Call's tab: what to wear for an hour, or how many verdicts are left
/// before there is a Call. It keeps no copy on the phone (round 73, item 15).
@MainActor
@Observable
public final class CallModel {
  public enum Content: Equatable, Sendable {
    /// Nothing is known yet.
    case loading
    /// Nothing could be read.
    case nothing
    case count(CallCount)
    case call(TheCall)
  }

  public let screen = ScreenID.call
  /// Why the last ask has no answer.
  public private(set) var notice: CopyKey?
  /// Counts the asks that failed, so that each is said, even one like the
  /// last.
  public private(set) var failures = 0
  /// Counts the Calls that came because the runner picked an hour or an effort,
  /// or tried one again. One read again by itself is not counted.
  public private(set) var picksAnswered = 0
  /// Whether the hour's sheet is open.
  public var isChoosingHour = false
  /// The hour being chosen. It stays once the sheet is told to close, which
  /// still draws it on its way out.
  public var hourPick: HourPick?

  private var answer: CallAnswer?
  private var answeredAt = Date.distantPast
  /// What the answer on show was asked with.
  private var answered = Sent()
  /// What is on its way.
  private var asking: Sent?
  /// A pick that was called off on its way. The next visit sends it.
  private var calledOff: Sent?
  /// What Try again sends.
  private var failed: Sent?
  private var sends = 0
  private var pagesClosed = 0
  private let source: any CallSource
  private let clock: any Clock
  private let calendar: Calendar
  private let askGate: @MainActor () async -> Void

  /// `zone` says when a picked day is over. `askGate` asks the app's root what
  /// is unfinished, for a refusal that says something is.
  public init(
    source: any CallSource, clock: any Clock, zone: TimeZone,
    askGate: @escaping @MainActor () async -> Void
  ) {
    self.source = source
    self.clock = clock
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    self.calendar = calendar
    self.askGate = askGate
  }

  public var content: Content {
    switch answer {
    case nil: notice == nil ? .loading : .nothing
    case let .count(count): .count(count)
    case let .call(call): .call(call)
    }
  }

  public var isLoading: Bool {
    asking != nil
  }

  /// The effort marked in the header. A pick is marked at once, before its
  /// Call comes.
  public var effort: Effort? {
    guard case let .call(call) = answer else { return nil }
    return (asking ?? calledOff)?.ask.effort ?? call.effort
  }

  /// The screen appeared, or came back to the front. A Call is for an hour
  /// that passes, so one read a while ago is asked for again. So is one from
  /// before a page of the website was put away: a run may have been logged there.
  public func appear(pagesClosed: Int) async {
    self.pagesClosed = pagesClosed
    let last = latest
    let isOld =
      asking == nil && clock.elapsed(since: answeredAt) >= FeedTiming.staleMinutes * 60
    if isOld || calledOff != nil || last.pagesClosed != pagesClosed {
      await send(last)
    }
  }

  /// Try again: the ask that failed is sent again.
  public func reload() async {
    await send(failed ?? answered)
  }

  public func pick(_ effort: Effort) async {
    guard effort != self.effort else { return }
    var next = latest
    next.ask.effort = effort
    next.isPicked = true
    await send(next)
  }

  public func chooseHour() {
    guard case let .call(call) = answer else { return }
    hourPick = HourPick(call.hour, usual: call.usual, asked: answered.ask.time)
    isChoosingHour = true
  }

  /// "Show this hour".
  public func showHour() async {
    guard isChoosingHour, let pick = hourPick else { return }
    isChoosingHour = false
    var next = latest
    next.ask.day = pick.day
    next.ask.time = pick.time
    next.dayPickedAt = clock.now()
    next.isPicked = true
    await send(next)
  }

  /// The runner's last word on the hour and the effort.
  private var latest: Sent {
    asking ?? calledOff ?? answered
  }

  /// The newest ask wins: an answer to an older one is dropped, even to one
  /// that asked the same.
  private func send(_ sent: Sent) async {
    var next = sent
    sends += 1
    next.number = sends
    next.pagesClosed = pagesClosed
    // "Tomorrow" is another day once the day it was picked on is over. The
    // server then takes the next time the hour comes.
    if !calendar.isDate(next.dayPickedAt, inSameDayAs: clock.now()) {
      next.ask.day = nil
    }
    asking = next
    calledOff = nil
    do {
      let answer = try await source.call(next.ask)
      guard asking?.number == next.number else { return }
      self.answer = answer
      answeredAt = clock.now()
      if next.isPicked {
        picksAnswered += 1
        next.isPicked = false
      }
      answered = next
      failed = nil
      notice = nil
      asking = nil
    } catch {
      guard asking?.number == next.number else { return }
      asking = nil
      // Without one the screen went away, or the runner did.
      guard let failure = ReadFailure(error) else {
        calledOff = next.isPicked ? next : nil
        return
      }
      failed = next
      notice = failure.cause
      failures += 1
      if failure.isUnfinished {
        await askGate()
      }
    }
  }
}

/// An ask as it was sent.
private struct Sent {
  var ask = CallAsk()
  /// When the runner picked its day.
  var dayPickedAt = Date.distantPast
  /// Whether the runner picked something in it, and has had no answer yet.
  var isPicked = false
  /// Tells two that ask the same apart.
  var number = 0
  /// How many pages of the website had been put away.
  var pagesClosed = 0
}
