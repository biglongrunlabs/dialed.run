import DialedDomain
import DialedRunStore
import Foundation

struct Failed: Error {}

/// Tuesday 2026-12-22, 7:00 AM in Chicago.
let morning = Date(timeIntervalSince1970: 1_797_944_400)

let chicago = TimeZone(identifier: "America/Chicago") ?? .gmt

/// A 48:12 run that began 56 minutes before `morning`, or that long before it.
func waiting(
  _ id: UUID = UUID(), startedAgo: TimeInterval = 3360, metres: Double? = 10000,
  isIndoor: Bool = false, kitID: String? = nil
) -> LoggableRun {
  LoggableRun(
    id: id,
    interval: RunInterval(start: morning - startedAgo, duration: RunDuration(seconds: 2892)),
    isIndoor: isIndoor, distance: metres.map(Distance.init), kitID: kitID
  )
}

func runID() throws -> RunID {
  var generator = SystemRandomNumberGenerator()
  return RunID(at: morning, using: &generator)
}
