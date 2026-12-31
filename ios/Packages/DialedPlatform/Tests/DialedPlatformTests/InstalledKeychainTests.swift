import DialedDomain
import DialedPlatform
import Foundation
import Synchronization
import Testing

/// What an earlier copy of the app left in the Keychain is forgotten on the
/// first start after an install, and at no other start.
final class InstalledKeychainTests {
  private let device = StubKeychain()
  private let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  private var support: URL {
    folder.appending(path: "Support")
  }

  private let ana = Account(id: "ana", email: "ana@example.com", isEmailConfirmed: true)

  deinit {
    try? FileManager.default.removeItem(at: folder)
  }

  /// One start of the app, over what is on the phone.
  private func start() -> InstalledKeychain {
    InstalledKeychain(device, mark: support.appending(path: "installed"))
  }

  /// iOS deletes the app's folder with the app, and leaves its Keychain items.
  private func deleteApp() throws {
    try FileManager.default.removeItem(at: folder)
  }

  private func signIn(_ token: String) async throws {
    try await SessionStore(keychain: start()).signIn(#require(SessionToken(token)), as: ana)
  }

  @Test func `the first start after an install forgets everything an earlier copy kept`() throws {
    for item in KeychainItem.allCases {
      try device.write(Data("earlier".utf8), to: item)
    }
    #expect(try start().read(.session) == nil)
    for item in KeychainItem.allCases {
      #expect(try device.read(item) == nil)
    }
  }

  @Test func `a runner who deletes the app and installs it again is not signed in`() async throws {
    try await signIn("first")
    try deleteApp()
    let sessions = SessionStore(keychain: start())
    #expect(try await sessions.token() == nil)
    #expect(try await sessions.account() == nil)
  }

  @Test func `a runner who updates the app, or starts it again, stays signed in`() async throws {
    try await signIn("first")
    for _ in 1 ... 2 {
      let sessions = SessionStore(keychain: start())
      #expect(try await sessions.token()?.bearer == "first")
      #expect(try await sessions.account() == ana)
    }
  }

  @Test func `whoever signs in after an install is still signed in at the next start`() async throws {
    try await signIn("first")
    try deleteApp()
    try await signIn("second")
    #expect(try await SessionStore(keychain: start()).token()?.bearer == "second")
  }

  @Test func `one start forgets once, and lets an item be removed`() throws {
    let keychain = start()
    #expect(try keychain.read(.session) == nil)
    try keychain.write(Data("kept".utf8), to: .session)
    try keychain.write(Data("ana".utf8), to: .account)
    #expect(try keychain.read(.session) == Data("kept".utf8))
    try keychain.remove(.session)
    #expect(try keychain.read(.session) == nil)
    #expect(try keychain.read(.account) == Data("ana".utf8))
  }

  @Test func `a first start on a locked phone gives nothing away, and forgets once it is open`() throws {
    try device.write(Data("earlier".utf8), to: .session)
    let keychain = start()
    device.isLocked.withLock { $0 = true }
    #expect(throws: StubKeychain.refusal) { try keychain.read(.session) }
    #expect(throws: StubKeychain.refusal) { try keychain.write(Data(), to: .session) }
    #expect(throws: StubKeychain.refusal) { try keychain.remove(.session) }
    device.isLocked.withLock { $0 = false }
    #expect(try keychain.read(.session) == nil)
  }

  @Test func `a later start on a locked phone forgets nothing`() async throws {
    try await signIn("first")
    device.isLocked.withLock { $0 = true }
    let keychain = start()
    #expect(throws: StubKeychain.refusal) { try keychain.read(.session) }
    device.isLocked.withLock { $0 = false }
    #expect(try keychain.read(.session) == Data("first".utf8))
  }

  @Test func `a mark that cannot be read yet is not a new install`() async throws {
    try await signIn("first")
    try allow(0o000, in: support)
    let keychain = start()
    #expect(throws: CocoaError.self) { try keychain.read(.session) }
    #expect(throws: CocoaError.self) { try keychain.write(Data(), to: .session) }
    #expect(throws: CocoaError.self) { try keychain.remove(.session) }
    #expect(try device.read(.session) == Data("first".utf8))
    try allow(0o755, in: support)
    #expect(try keychain.read(.session) == Data("first".utf8))
  }

  @Test func `an app that was signed in before there was a mark is signed out once`() async throws {
    try await SessionStore(keychain: device).signIn(#require(SessionToken("first")), as: ana)
    #expect(try await SessionStore(keychain: start()).token() == nil)
    try await signIn("second")
    #expect(try await SessionStore(keychain: start()).token()?.bearer == "second")
  }

  @Test func `with no room for the mark, the app starts, and a sign-in is refused, not lost`() throws {
    try device.write(Data("earlier".utf8), to: .session)
    try FileManager.default.createDirectory(at: support, withIntermediateDirectories: true)
    try allow(0o555, in: support)
    let keychain = start()
    #expect(try keychain.read(.session) == nil)
    #expect(throws: CocoaError.self) { try keychain.write(Data("new".utf8), to: .session) }
    #expect(try device.read(.session) == nil)
    try allow(0o755, in: support)
    try keychain.write(Data("new".utf8), to: .session)
    #expect(try start().read(.session) == Data("new".utf8))
  }

  private func allow(_ permissions: Int, in folder: URL) throws {
    try FileManager.default.setAttributes(
      [.posixPermissions: permissions], ofItemAtPath: folder.path(percentEncoded: false)
    )
  }
}
