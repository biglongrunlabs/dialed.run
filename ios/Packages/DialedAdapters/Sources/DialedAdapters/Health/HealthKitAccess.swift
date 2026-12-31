public import DialedDomain
public import DialedPlatform
public import HealthKit

/// Apple Health's permission sheet, behind `HealthAccess`.
public struct HealthKitAccess: HealthAccess {
  private let store: HKHealthStore

  /// Over the app's own store, for a caller that may not name HealthKit.
  public init() {
    self.init(store: HealthTypes.store)
  }

  public init(store: HKHealthStore) {
    self.store = store
  }

  public func setup() async throws -> HealthSetup {
    guard HKHealthStore.isHealthDataAvailable() else { return .unavailable }
    let status = try await store.statusForAuthorizationRequest(toShare: [], read: HealthTypes.read)
    return status == .unnecessary ? .asked : .notAsked
  }

  public func ask() async throws {
    try await store.requestAuthorization(toShare: [], read: HealthTypes.read)
  }
}
