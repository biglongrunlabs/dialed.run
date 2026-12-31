import DialedDomain
import Foundation
import Testing

struct RunDayTests {
  private let web: DaysFile

  init() throws {
    web = try Golden("days").file
  }

  @Test func `a day and a time are the web's in every zone`() {
    for row in web.dayLabel {
      #expect(day(row).label == row.out)
    }
    for row in web.monthDayLabel {
      #expect(day(row).monthDay == row.out)
    }
    for row in web.proseDayLabel {
      #expect(day(row).prose == row.out)
    }
    for row in web.clockLabel {
      #expect(day(row).clock == row.out)
    }
  }

  @Test func `a run is read in its own zone, then its runner's, then UTC`() {
    for row in web.runZoneOf {
      let day = RunDay(startedAt: .now, observedZone: row.observed, runnerZone: row.runner)
      #expect(day.zone.identifier == row.out ?? TimeZone.gmt.identifier)
    }
    for row in web.runDayOf {
      let start = Date(timeIntervalSince1970: row.epochSeconds)
      let day = RunDay(startedAt: start, observedZone: row.observed, runnerZone: row.runner)
      #expect(day.label == row.out)
    }
  }

  @Test func `every month and weekday has its own name`() {
    // The vectors reach four months; these are the 1st of each in 2025.
    let days = (1 ... 12).compactMap { month in
      let first = DateComponents(
        calendar: Calendar(identifier: .gregorian), timeZone: .gmt,
        year: 2025, month: month, day: 1
      )
      return first.date.map { RunDay(startedAt: $0, observedZone: nil, runnerZone: nil).label }
    }
    #expect(days == [
      "Wed Jan 1", "Sat Feb 1", "Sat Mar 1", "Tue Apr 1", "Thu May 1", "Sun Jun 1",
      "Tue Jul 1", "Fri Aug 1", "Mon Sep 1", "Wed Oct 1", "Sat Nov 1", "Mon Dec 1"
    ])
  }

  /// 2025-03-09 is 23 hours long in Chicago, and 2025-11-02 is 25.
  @Test(arguments: [
    ("2025-03-09T23:59:00-05:00", "2025-03-09T00:01:00-06:00", 0),
    ("2025-03-10T00:01:00-05:00", "2025-03-09T00:01:00-06:00", 1),
    ("2025-03-10T00:01:00-05:00", "2025-03-08T23:59:00-06:00", 2),
    ("2025-11-03T00:01:00-06:00", "2025-11-02T23:59:00-06:00", 1),
    ("2025-11-02T23:59:00-06:00", "2025-11-02T00:01:00-05:00", 0)
  ])
  func `days are counted by the calendar, not by hours`(
    now: String, start: String, days: Int
  ) throws {
    let day = try RunDay(
      startedAt: Date(start, strategy: .iso8601), observedZone: nil, runnerZone: "America/Chicago"
    )
    #expect(try day.daysBefore(Date(now, strategy: .iso8601)) == days)
  }

  @Test func `a run says today, yesterday or its day`() {
    // Friday 2026-12-18, 6:12 AM in UTC.
    let start = Date(timeIntervalSince1970: 1_797_574_320)
    let day = RunDay(startedAt: start, observedZone: nil, runnerZone: nil)
    let said = [0, 1, 2].map { CopyKey.startOf(day, now: start + $0 * 86400) }
    #expect(said == ["Today, 6:12 AM", "Yesterday, 6:12 AM", "Fri, Dec 18, 6:12 AM"])
  }

  private func day(_ row: DaysFile.Label) -> RunDay {
    RunDay(
      startedAt: Date(timeIntervalSince1970: row.epochSeconds),
      observedZone: row.timeZone, runnerZone: nil
    )
  }
}
