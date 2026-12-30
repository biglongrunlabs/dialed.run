/// A time of day on the runner's clock, to the minute, on no day in
/// particular.
public struct ClockTime: Comparable, Hashable, Sendable {
  private static let minutesInAnHour = 60

  /// The times a runner may set by hand, which are the website's: every quarter
  /// hour from the first to the last.
  public static let settable = ClockTime(onTheHour: 4) ... ClockTime(onTheHour: 22)
  public static let minutesApart = 15

  public let hour: Int
  public let minute: Int

  public init?(hour: Int, minute: Int) {
    guard (0 ..< 24).contains(hour), (0 ..< Self.minutesInAnHour).contains(minute) else {
      return nil
    }
    self.hour = hour
    self.minute = minute
  }

  /// "06:15", as the API writes it.
  public init?(_ written: String) {
    let parts = written.split(separator: ":")
    guard parts.count == 2, let hour = Int(parts[0]), let minute = Int(parts[1]) else {
      return nil
    }
    self.init(hour: hour, minute: minute)
  }

  private init(onTheHour hour: Int) {
    self.hour = hour
    minute = 0
  }

  /// "06:15".
  public var written: String {
    "\(Wording.padded(hour)):\(Wording.padded(minute))"
  }

  /// "6:15 AM", and "6:15 AM UTC" while the runner's zone is not known.
  public func words(isUTC: Bool) -> String {
    let clock = Wording.clock(hour, minute)
    return isUTC ? "\(clock) UTC" : clock
  }

  public static func < (one: ClockTime, other: ClockTime) -> Bool {
    one.minutes < other.minutes
  }

  private var minutes: Int {
    hour * Self.minutesInAnHour + minute
  }
}
