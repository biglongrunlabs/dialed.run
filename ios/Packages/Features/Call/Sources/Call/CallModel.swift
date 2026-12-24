public import DialedDomain
public import DialedPlatform
public import Observation
import DialedAPI
import DialedDesignCore
import Foundation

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
  /// Whether the hour's sheet is open.
  public var isChoosingHour = false
  /// The hour being chosen. It stays once the sheet is told to close, which
  /// still draws it on its way out.
  public var hourPick: HourPick?

  private var answer: CallAnswer?
  private var answeredAt = Date.distantPast
  /// What the answer on show was asked with.
  private var ask = CallAsk()
  /// What is on its way.
  private var asking: CallAsk?
  /// What Try again sends.
  private var failed: CallAsk?
  private let source: any CallSource
  private let clock: any Clock
  private let askGate: @MainActor () async -> Void

  /// `askGate` asks the app's root what is unfinished, for a refusal that
  /// says something is.
  public init(
    source: any CallSource, clock: any Clock, askGate: @escaping @MainActor () async -> Void
  ) {
    self.source = source
    self.clock = clock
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
    return asking?.effort ?? call.effort
  }

  /// The screen appeared, or came back to the front. A Call is for an hour
  /// that passes, so one read a while ago is asked for again.
  public func appear() async {
    if asking == nil, clock.elapsed(since: answeredAt) >= FeedTiming.staleMinutes * 60 {
      await send(ask)
    }
  }

  /// Try again, or a pull to refresh. An ask that failed is sent again.
  public func reload() async {
    await send(failed ?? ask)
  }

  public func pick(_ effort: Effort) async {
    guard effort != self.effort else { return }
    var next = asking ?? ask
    next.effort = effort
    await send(next)
  }

  public func chooseHour() {
    guard case let .call(call) = answer else { return }
    hourPick = HourPick(call.hour, usual: call.usual)
    isChoosingHour = true
  }

  /// "Show this hour".
  public func showHour() async {
    guard isChoosingHour, let pick = hourPick else { return }
    isChoosingHour = false
    var next = asking ?? ask
    next.day = pick.day
    next.time = pick.time
    await send(next)
  }

  /// The newest ask wins: an answer to an older one is dropped.
  private func send(_ next: CallAsk) async {
    asking = next
    do {
      let answer = try await source.call(next)
      guard asking == next else { return }
      self.answer = answer
      answeredAt = clock.now()
      ask = next
      failed = nil
      notice = nil
      asking = nil
    } catch {
      guard asking == next else { return }
      asking = nil
      // Without one the screen went away, or the runner did.
      guard let failure = ReadFailure(error) else { return }
      failed = next
      notice = failure.cause
      failures += 1
      if failure.isUnfinished {
        await askGate()
      }
    }
  }
}
