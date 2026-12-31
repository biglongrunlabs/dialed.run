public import DialedDomain
public import Foundation
import DialedRunStore

/// One run in the "Ready to log" list, in the words it is drawn and said in.
public struct RunRow: Equatable, Identifiable, Sendable {
  /// Its workout's id.
  public let id: UUID
  /// How far it went, or how long it took while no distance is known (iOS-2
  /// item 23).
  public let heading: Forms
  public let place: CopyKey?
  /// "Today, 6:04 AM".
  public let start: String
  /// Nothing when the heading says it.
  public let duration: Forms?

  init(_ run: LoggableRun, in unit: DistanceUnit, now: Date, zone: TimeZone) {
    let took = run.interval.duration
    let time = Forms(shown: took.clock, said: took.spoken)
    id = run.id
    heading = run.distance?.forms(in: unit) ?? time
    place = run.isIndoor ? .runs(.indoor) : nil
    start = CopyKey.startOf(
      RunDay(startedAt: run.interval.start, observedZone: nil, runnerZone: zone.identifier),
      now: now
    )
    duration = run.distance == nil ? nil : time
  }
}
