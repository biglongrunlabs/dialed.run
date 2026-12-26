import DialedDomain
import DialedPlatform
import Foundation
import Gates
import Testing

/// Whose copies a start finds on the phone. The app may have been closed
/// before it removed another runner's.
@MainActor
final class OwnerTests: GatePhone {
  private let ben = Account(id: "ben", email: "ben@example.com", isEmailConfirmed: true)

  /// Starts the app anew, up to its first screen.
  private func start() async {
    let root = root(over: SessionStore(keychain: keychain))
    await root.askAgain()
    #expect(root.screen == .home)
  }

  @Test func `the runner's own copies stay`() async throws {
    try await signedIn(as: ana)
    try own("ana")
    await start()
    #expect(forgotten.count == 0)
    #expect(await runs.calls == ["signed in as ana"])
  }

  @Test func `another runner's are removed once, and their runs hidden`() async throws {
    try own("ana")
    try await signedIn(as: ben)
    service.runner(.success("ben"))
    await start()
    await start()
    #expect(forgotten.count == 1)
    #expect(await runs.calls == ["hide", "signed in as ben", "signed in as ben"])
  }

  @Test func `with no owner written down they are removed once`() async throws {
    try await signedIn(as: ana)
    await start()
    await start()
    #expect(forgotten.count == 1)
  }

  @Test func `where the owner cannot be written down, each start removes them`() async throws {
    try FileManager.default.createDirectory(
      at: memory.deletingLastPathComponent(), withIntermediateDirectories: true,
      attributes: [.posixPermissions: 0o500]
    )
    try await signedIn(as: ana)
    await start()
    await start()
    #expect(forgotten.count == 2)
  }

  @Test func `what could not be removed is removed at the next start`() async throws {
    try own("ana")
    try await signedIn(as: ben)
    forgotten.leaveSome(true)
    await start()
    forgotten.leaveSome(false)
    await start()
    #expect(forgotten.count == 2)
    await start()
    #expect(forgotten.count == 2)
  }

  @Test func `a sign-out leaves no owner`() async throws {
    try await signedIn(as: ana)
    await start()
    let owner = memory.appendingPathExtension("owner")
    #expect(try String(contentsOf: owner, encoding: .utf8) == "ana")
    try await sessions.signOut()
    await root().askAgain()
    #expect(!FileManager.default.fileExists(atPath: owner.path))
  }
}
