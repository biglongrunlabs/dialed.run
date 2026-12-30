#if DEBUG
  import Foundation
  import HealthKit
  import SwiftUI

  /// The workouts `DIALED_SEED_HEALTH=<name>` saves to Apple Health, all made
  /// up (docs/ios/workplan/05-testing.md, TEST-10).
  public enum HealthSeed: String, CaseIterable, Sendable {
    /// Five kilometres that ended an hour ago.
    case recentRun = "recent-run"
    /// The same, 13 hours ago: past the 12 hours the app asks within (D-256).
    case oldRun = "old-run"

    private var endedAgo: TimeInterval {
      switch self {
      case .recentRun: 60 * 60
      case .oldRun: 13 * 60 * 60
      }
    }

    /// Asks to write workouts, which shows Apple's sheet the first time, then
    /// puts this one in place of any this app saved before. It reads no
    /// workout, and it does nothing on a phone.
    func save(to store: HKHealthStore, now: Date) async throws {
      #if targetEnvironment(simulator)
        let distance = HKQuantityType(.distanceWalkingRunning)
        try await store.requestAuthorization(toShare: [.workoutType(), distance], read: [])
        for type in [HKObjectType.workoutType(), distance] {
          try await store.deleteObjects(of: type, predicate: HKQuery.predicateForObjects(from: .default()))
        }

        let end = now.addingTimeInterval(-endedAgo)
        let start = end.addingTimeInterval(-25 * 60)
        let run = HKWorkoutConfiguration()
        run.activityType = .running
        run.locationType = .outdoor
        let builder = HKWorkoutBuilder(healthStore: store, configuration: run, device: nil)
        try await builder.beginCollection(at: start)
        try await builder.addSamples([
          HKQuantitySample(
            type: distance, quantity: HKQuantity(unit: .meter(), doubleValue: 5000), start: start, end: end
          )
        ])
        try await builder.addMetadata([HKMetadataKeyIndoorWorkout: false])
        try await builder.endCollection(at: end)
        try await builder.finishWorkout()
      #else
        throw HealthSeedError.onlyOnASimulator
      #endif
    }
  }

  enum HealthSeedError: Error {
    case onlyOnASimulator
  }

  extension View {
    /// Saves the seed's workouts when the view appears. A test sees a failure
    /// as the run it never finds, and the reason in the log.
    func savesToHealth(_ seed: HealthSeed?) -> some View {
      task {
        do {
          try await seed?.save(to: HKHealthStore(), now: .now)
        } catch {
          NSLog("DIALED_SEED_HEALTH: %@", "\(error)")
        }
      }
    }
  }
#endif
