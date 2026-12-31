import DialedDomain
import DialedPlatform
import DialedRunStore
import Foundation
import Testing

private struct Allowed: NotificationAccess {
  func permission() async -> NotificationPermission {
    .allowed
  }

  func ask() async throws {}
}

@Test func `the phone's own Health, question and runs reach Log a run`() async throws {
  let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  let phone = Phone()
  let launch = Launch(folder, phone, Server())
  let edges = RunEdges(health: phone, notifications: Allowed(), store: launch.store)
  #expect(try await edges.health.setup() == .asked)
  #expect(await edges.notifications.permission() == .allowed)
  #expect((edges.store as? PhoneRunStore) === launch.store)
}
