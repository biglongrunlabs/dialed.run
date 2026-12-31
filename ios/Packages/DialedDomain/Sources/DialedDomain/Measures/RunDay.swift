public import Foundation

/// When a run happened, read where it happened: in the zone its weather was
/// observed in, else its runner's own, else UTC. The words come from fixed
/// English tables, so the phone's language and its 24-hour setting change
/// nothing here.
public struct RunDay: Equatable, Sendable {
  private static let weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
  private static let months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
  ]

  public let startedAt: Date
  public let zone: TimeZone

  /// A zone's name is a third party's answer, so one this phone does not
  /// know counts as missing.
  public init(startedAt: Date, observedZone: String?, runnerZone: String?) {
    self.startedAt = startedAt
    zone =
      observedZone.flatMap(TimeZone.init(identifier:))
        ?? runnerZone.flatMap(TimeZone.init(identifier:))
        ?? .gmt
  }

  /// "Sat Aug 29", for a row of cells in mono.
  public var label: String {
    "\(weekday) \(monthDay)"
  }

  /// "Sat, Aug 29", as a sentence has it.
  public var prose: String {
    "\(weekday), \(monthDay)"
  }

  /// "6:04 AM".
  public var clock: String {
    Wording.clock(
      calendar.component(.hour, from: startedAt), calendar.component(.minute, from: startedAt)
    )
  }

  /// How many days before today it was, by the calendar where it happened: 0
  /// for today, whatever the hour.
  public func daysBefore(_ now: Date) -> Int? {
    calendar.dateComponents(
      [.day], from: calendar.startOfDay(for: startedAt), to: calendar.startOfDay(for: now)
    ).day
  }

  var weekday: String {
    Self.weekdays[calendar.component(.weekday, from: startedAt) - 1]
  }

  /// "Aug 29".
  public var monthDay: String {
    let month = Self.months[calendar.component(.month, from: startedAt) - 1]
    return "\(month) \(calendar.component(.day, from: startedAt))"
  }

  var calendar: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    return calendar
  }
}
