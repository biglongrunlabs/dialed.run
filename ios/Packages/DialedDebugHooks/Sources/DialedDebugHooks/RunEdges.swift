public import DialedPlatform
public import DialedRunStore

/// What Log a run needs of the phone: Apple Health, the notification question
/// and the waiting runs.
public struct RunEdges: Sendable {
  public let health: any HealthAccess
  public let notifications: any NotificationAccess
  public let store: any RunStore

  public init(
    health: any HealthAccess, notifications: any NotificationAccess, store: any RunStore
  ) {
    self.health = health
    self.notifications = notifications
    self.store = store
  }
}
