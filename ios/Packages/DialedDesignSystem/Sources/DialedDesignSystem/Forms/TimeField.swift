public import DialedDomain
public import SwiftUI
import DialedDesignCore
import UIKit

/// The system's own time picker, held to a range and to steps of some minutes.
/// It is always in the app's clock, "6:15 AM", whatever the phone's is.
public struct TimeField: UIViewRepresentable {
  private let label: CopyKey
  private let range: ClosedRange<ClockTime>
  private let step: Int
  @Binding private var time: ClockTime

  public init(
    _ label: CopyKey, _ time: Binding<ClockTime>, in range: ClosedRange<ClockTime>, step: Int
  ) {
    self.label = label
    self.range = range
    self.step = step
    _time = time
  }

  public func makeUIView(context: Context) -> UIDatePicker {
    let picker = UIDatePicker()
    picker.datePickerMode = .time
    picker.preferredDatePickerStyle = .compact
    picker.calendar = Self.calendar
    picker.timeZone = Self.calendar.timeZone
    picker.locale = Self.calendar.locale
    picker.minuteInterval = step
    picker.minimumDate = Self.date(of: range.lowerBound)
    picker.maximumDate = Self.date(of: range.upperBound)
    picker.accessibilityLabel = label.text
    picker.addTarget(context.coordinator, action: #selector(Picked.changed), for: .valueChanged)
    return picker
  }

  public func updateUIView(_ picker: UIDatePicker, context: Context) {
    context.coordinator.pick = { time = $0 }
    if let date = Self.date(of: time), picker.date != date {
      picker.date = date
    }
  }

  public func makeCoordinator() -> Picked {
    Picked()
  }

  public final class Picked: NSObject {
    fileprivate var pick: (ClockTime) -> Void = { _ in }

    @objc fileprivate func changed(_ picker: UIDatePicker) {
      let parts = TimeField.calendar.dateComponents([.hour, .minute], from: picker.date)
      if let time = ClockTime(hour: parts.hour ?? 0, minute: parts.minute ?? 0) {
        pick(time)
      }
    }
  }

  /// A day with no clock change in it: only the time on it is read.
  fileprivate static let calendar: Calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .gmt
    calendar.locale = Locale(identifier: "en_US")
    return calendar
  }()

  private static func date(of time: ClockTime) -> Date? {
    calendar.date(from: DateComponents(year: 2001, hour: time.hour, minute: time.minute))
  }
}
