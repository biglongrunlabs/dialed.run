import Foundation

/// The day a Call is for. The raw value is the API's.
public enum CallDay: String, CaseIterable, Sendable {
  case today
  case tomorrow

  public var label: String {
    rawValue.capitalized
  }
}

/// The hour a Call is for, on the runner's clock.
public struct CallHour: Equatable, Sendable {
  public let day: CallDay
  public let time: ClockTime
  /// The runner's zone is not known, so the clock is UTC's.
  public let isUTC: Bool

  public init(day: CallDay, time: ClockTime, isUTC: Bool) {
    self.day = day
    self.time = time
    self.isUTC = isUTC
  }

  /// "Tomorrow · 6:15 AM", said with a comma.
  public var forms: Forms {
    let clock = time.words(isUTC: isUTC)
    return Forms(shown: "\(day.label) · \(clock)", said: "\(day.label), \(clock)")
  }

  /// "Tomorrow · 6:15 AM · Easy".
  public func forms(at effort: Effort) -> Forms {
    Forms(
      shown: "\(forms.shown) · \(effort.label)",
      said: "\(forms.said), \(effort.label.lowercased())"
    )
  }
}

/// What the Call is asked. What is left out is the server's to choose.
public struct CallAsk: Equatable, Sendable {
  public enum Time: Equatable, Sendable {
    case now
    case clock(ClockTime)
  }

  public var day: CallDay?
  public var time: Time?
  public var effort: Effort?

  public init(day: CallDay? = nil, time: Time? = nil, effort: Effort? = nil) {
    self.day = day
    self.time = time
    self.effort = effort
  }
}
