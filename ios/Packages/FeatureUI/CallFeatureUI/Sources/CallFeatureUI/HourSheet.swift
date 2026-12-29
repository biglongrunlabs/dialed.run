import Call
import DialedDesignCore
import DialedDesignSystem
import DialedDomain
import SwiftUI

/// The day and the time to ask about. Nothing is asked until "Show this hour".
struct HourSheet: View {
  @Binding var pick: HourPick
  let show: () -> Void

  var body: some View {
    Segmented(.call(.day), CallDay.allCases.map { Choice($0, Forms($0.label)) }, picked: day)
    ChoiceRows(.call(.time), pick.rows.map(choice), picked: row) { row in
      if row == .other {
        TimeField(.call(.otherTime), other, in: ClockTime.settable, step: ClockTime.minutesApart)
      }
    }
    ActionButton(.call(.showHour), .ink, action: show)
  }

  private func choice(_ row: HourPick.Row) -> RowChoice<HourPick.Row> {
    switch row {
    case .usual: RowChoice(row, .call(.usual), note: pick.usual?.words(isUTC: pick.isUTC))
    case .now where !pick.isOffered(row):
      RowChoice(row, .call(.now), note: CopyKey.call(.todayOnly).text, isOffered: false)
    case .now: RowChoice(row, .call(.now))
    case .other: RowChoice(row, .call(.otherTime))
    }
  }

  private var day: Binding<CallDay> {
    Binding { pick.day } set: { pick.choose($0) }
  }

  private var row: Binding<HourPick.Row> {
    Binding { pick.row } set: { pick.choose($0) }
  }

  private var other: Binding<ClockTime> {
    Binding { pick.other } set: { pick.choose($0) }
  }
}
