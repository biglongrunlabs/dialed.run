@testable import DialedAPI
import Foundation
import Testing

struct ServerDatesTests {
  private let dates = ServerDates()

  @Test(arguments: [
    ("2026-12-23T04:57:28.250Z", 1_798_001_848.25), ("2026-12-23T04:57:28Z", 1_798_001_848),
    // A run's start is sent in the zone it was run in.
    ("2026-12-22T23:57:28-05:00", 1_798_001_848), ("2026-12-23T10:27:28+05:30", 1_798_001_848),
    ("2026-12-22T23:57:28.250-05:00", 1_798_001_848.25)
  ])
  func `a time is read with milliseconds and without, in any zone`(sent: String, seconds: Double) throws {
    #expect(try abs(dates.decode(sent).timeIntervalSince1970 - seconds) < 0.0005)
  }

  @Test(arguments: ["", "yesterday", "2026-12-23"])
  func `anything else is not a time`(sent: String) {
    #expect(throws: (any Error).self) { try dates.decode(sent) }
  }

  @Test func `a time is sent as the server writes it`() {
    #expect(dates.encode(Date(timeIntervalSince1970: 1_798_001_848.25)) == "2026-12-23T04:57:28.250Z")
  }
}
