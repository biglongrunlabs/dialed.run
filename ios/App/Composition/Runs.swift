import DialedClosetStore
import DialedDebugHooks
import DialedDomain
import Foundation
import Log
import Runs

extension CompositionRoot {
  func logRunModel(_ edges: RunEdges) -> LogRunModel {
    LogRunModel(
      health: edges.health, notifications: edges.notifications, store: edges.store,
      unit: { [closet] in await closet.saved()?.units.distance ?? .miles },
      clock: clock, zone: .current, lookForRuns: { await lookForRuns() }
    )
  }

  func storedRun(_ workout: UUID, _ edges: RunEdges) -> StoredRun {
    StoredRun(workout: workout, store: edges.store, zone: .current)
  }
}
