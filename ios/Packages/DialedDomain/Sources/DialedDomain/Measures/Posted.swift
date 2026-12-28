public import Foundation

public extension RunDay {
  private static let minute = 60.0
  private static let hour = 60 * minute
  private static let day = 24 * hour
  private static let daysInAWeek = 7

  /// When a run was, as someone reads it at `now`: "2h ago" today, else its day
  /// and time, "Yesterday · 5:40 PM". Days are counted where the run was.
  func posted(at now: Date) -> Forms {
    let days = daysBack(from: now)
    if days == 0 {
      return ago(now.timeIntervalSince(startedAt))
    }
    let name = days == 1 ? "Yesterday" : days < Self.daysInAWeek ? weekday : label
    // The space before the dot does not break, so no line ends on a dot.
    return Forms(shown: "\(name)\u{A0}· \(clock)", said: "\(name), \(clock)")
  }

  private func ago(_ seconds: TimeInterval) -> Forms {
    if seconds < Self.hour {
      let minutes = max(1, Int(seconds / Self.minute))
      return Forms(shown: "\(minutes)m ago", said: "\(Wording.counted(minutes, "minute")) ago")
    }
    let hours = Int(seconds / Self.hour)
    return Forms(shown: "\(hours)h ago", said: "\(Wording.counted(hours, "hour")) ago")
  }

  private func daysBack(from now: Date) -> Int {
    let between = calendar.startOfDay(for: now).timeIntervalSince(calendar.startOfDay(for: startedAt))
    // A day the clocks change on is an hour longer or shorter.
    return Rounding.whole(between / Self.day)
  }
}
