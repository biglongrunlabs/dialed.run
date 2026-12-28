public import DialedDomain

/// What the sheet for the hour holds until "Show this hour" asks for it: a day,
/// and one of three times.
public struct HourPick: Equatable, Sendable {
  public enum Row: CaseIterable, Sendable {
    /// When the runner usually starts.
    case usual
    case now
    case other
  }

  public private(set) var day: CallDay
  public private(set) var row: Row
  /// Kept while another row is chosen, so it comes back with its own.
  public private(set) var other: ClockTime
  public let usual: ClockTime?
  public let isUTC: Bool

  /// `shown` is the hour of the Call on screen, and `asked` what it was asked
  /// with: Now stays Now, though its Call is for a time on the clock.
  init(_ shown: CallHour, usual: ClockTime?, asked: CallAsk.Time? = nil) {
    day = shown.day
    self.usual = usual
    isUTC = shown.isUTC
    row =
      if asked == .now, shown.day == .today {
        .now
      } else {
        shown.time == usual ? .usual : .other
      }
    other = min(max(shown.time, ClockTime.settable.lowerBound), ClockTime.settable.upperBound)
  }

  /// A runner with no runs has no usual start.
  public var rows: [Row] {
    Row.allCases.filter { $0 != .usual || usual != nil }
  }

  /// Now is today's only.
  public func isOffered(_ row: Row) -> Bool {
    row != .now || day == .today
  }

  /// A day changed while Now was chosen takes the usual start, or another time
  /// where there is none.
  public mutating func choose(_ day: CallDay) {
    self.day = day
    if !isOffered(row) {
      row = usual == nil ? .other : .usual
    }
  }

  public mutating func choose(_ row: Row) {
    self.row = row
  }

  /// Setting the other time chooses it too.
  public mutating func choose(_ time: ClockTime) {
    other = time
    row = .other
  }

  var time: CallAsk.Time {
    switch row {
    case .usual: .clock(usual ?? other)
    case .now: .now
    case .other: .clock(other)
    }
  }
}
