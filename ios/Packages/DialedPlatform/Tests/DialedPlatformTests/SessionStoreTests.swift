import DialedDomain
@testable import DialedPlatform
import Foundation
import Synchronization
import Testing

/// The session's life over a Keychain (PLAT-13).
struct SessionStoreTests {
  private let keychain = StubKeychain()
  private let first: SessionToken
  private let second: SessionToken
  private let ana = Account(id: "ana", email: "ana@example.com", isEmailConfirmed: false)

  init() throws {
    first = try #require(SessionToken("first"))
    second = try #require(SessionToken("second"))
  }

  private func stored() -> String? {
    keychain.values.withLock { $0[.session] }.flatMap { String(bytes: $0, encoding: .utf8) }
  }

  @Test func `what sign-in answered is there after a relaunch`() async throws {
    try await SessionStore(keychain: keychain).signIn(first)
    #expect(try await SessionStore(keychain: keychain).token() == first)
  }

  @Test func `nobody is signed in on a new phone, or with an entry that holds no token`() async throws {
    #expect(try await SessionStore(keychain: keychain).token() == nil)
    for unreadable in [Data(), Data([0xFF])] {
      keychain.write(unreadable, to: .session)
      #expect(try await SessionStore(keychain: keychain).token() == nil)
    }
  }

  @Test func `a token the server rotated replaces the Keychain's`() async throws {
    let store = SessionStore(keychain: keychain)
    try await store.signIn(first)
    try await store.replace(first, with: second)
    #expect(try await store.token() == second)
    #expect(stored() == "second")
  }

  @Test func `a late rotation brings back nobody's session`() async throws {
    let store = SessionStore(keychain: keychain)
    try await store.signIn(first)
    try await store.signOut()
    try await store.replace(first, with: second)
    #expect(try await store.token() == nil)
    #expect(stored() == nil)
  }

  @Test func `the same token again is not written again`() async throws {
    let store = SessionStore(keychain: keychain)
    try await store.signIn(first)
    try await store.replace(first, with: first)
    #expect(keychain.writes.withLock { $0 } == 1)
  }

  @Test func `a session the server ended is forgotten, and says so`() async throws {
    let store = SessionStore(keychain: keychain)
    try await store.signIn(first)
    try await store.refused(first)
    #expect(try await store.token() == nil)
    #expect(stored() == nil)
    #expect(await next(of: store) == .expired)
  }

  @Test func `a late refusal of an older token ends nothing`() async throws {
    let store = SessionStore(keychain: keychain)
    try await store.signIn(second)
    try await store.refused(first)
    #expect(try await store.token() == second)
    #expect(await next(of: store) == .signedIn)
  }

  @Test func `signing out forgets, and says so`() async throws {
    let store = SessionStore(keychain: keychain)
    try await store.signIn(first)
    try await store.signOut()
    #expect(stored() == nil)
    #expect(await next(of: store) == .signedOut)
  }

  @Test func `whose session it was outlives one the server ended, until it is forgotten`() async throws {
    let store = SessionStore(keychain: keychain)
    try await store.signIn(first, as: ana)
    try await store.refused(first)
    #expect(try await SessionStore(keychain: keychain).account() == ana)
    try await store.forgetAccount()
    #expect(try await store.account() == nil)
  }

  @Test func `signing out forgets whose session it was`() async throws {
    let store = SessionStore(keychain: keychain)
    try await store.signIn(first, as: ana)
    try await store.signOut()
    #expect(try await store.account() == nil)
  }

  @Test func `a send gets no token once someone signed out or in`() async throws {
    let store = SessionStore(keychain: keychain)
    try await store.signIn(first)
    let began = await store.turn
    #expect(try await store.token(at: began) == first)
    try await store.replace(first, with: second)
    #expect(try await store.token(at: began) == second)
    try await store.signOut()
    await #expect(throws: SignInChanged()) { try await store.token(at: began) }
    try await store.signIn(second)
    await #expect(throws: SignInChanged()) { try await store.token(at: began) }
    #expect(try await store.token(at: nil) == second)
  }

  @Test func `a late sign-in does not undo a sign-out`() async throws {
    let store = SessionStore(keychain: keychain)
    let began = await store.turn
    try await store.signOut()
    #expect(try await !store.signIn(first, as: ana, begunAt: began))
    #expect(try await store.token() == nil)
    #expect(try await store.account() == nil)
    #expect(await next(of: store) == .signedOut)
  }

  @Test func `a late sign-in does not take the place of a newer one`() async throws {
    let store = SessionStore(keychain: keychain)
    let began = await store.turn
    #expect(try await store.signIn(second, as: ana, begunAt: began))
    let ben = Account(id: "ben", email: "ben@example.com", isEmailConfirmed: true)
    #expect(try await !store.signIn(first, as: ben, begunAt: began))
    #expect(try await store.token() == second)
    #expect(try await store.account() == ana)
  }

  @Test func `a session that ended does not stop the sign-in after it`() async throws {
    let store = SessionStore(keychain: keychain)
    try await store.signIn(first, as: ana)
    let began = await store.turn
    try await store.refused(first)
    #expect(try await store.signIn(second, as: ana, begunAt: began))
    #expect(try await store.token() == second)
  }

  @Test func `a sign-out is one also when the account cannot be removed`() async throws {
    let store = SessionStore(keychain: keychain)
    try await store.signIn(first, as: ana)
    keychain.keeps.withLock { $0 = .account }
    #expect(try await store.signOut() == first)
    #expect(try await store.token() == nil)
    #expect(await next(of: store) == .signedOut)
  }

  @Test func `a sign-in that names nobody is not taken for the runner before`() async throws {
    let store = SessionStore(keychain: keychain)
    try await store.signIn(first, as: ana)
    try await store.signIn(second)
    #expect(try await store.account() == nil)
  }

  @Test func `only an answer about whoever is signed in changes the account`() async throws {
    let store = SessionStore(keychain: keychain)
    try await store.update(ana)
    #expect(try await store.account() == nil)
    try await store.signIn(first)
    try await store.update(ana)
    #expect(try await store.account() == ana)
    let moved = Account(id: "ana", email: "new@example.com", isEmailConfirmed: true)
    try await store.update(moved)
    try await store.update(Account(id: "ben", email: "ben@example.com", isEmailConfirmed: true))
    #expect(try await store.account() == moved)
  }

  @Test func `a locked phone is not a signed-out one`() async throws {
    keychain.write(Data("first".utf8), to: .session)
    keychain.isLocked.withLock { $0 = true }
    let store = SessionStore(keychain: keychain)
    await #expect(throws: KeychainError(status: -25308)) { try await store.token() }
    keychain.isLocked.withLock { $0 = false }
    #expect(try await store.token() == first)
  }

  @Test func `no print of a token shows it`() {
    var dumped = ""
    dump(first, to: &dumped)
    #expect(!"\(first) \(String(reflecting: first)) \(dumped)".contains("first"))
    #expect(SessionToken("") == nil)
  }

  private func next(of store: SessionStore) async -> SessionState? {
    var changes = store.changes.makeAsyncIterator()
    return await changes.next()
  }
}

/// This package's tests cannot link DialedTestSupport, which depends on it.
private final class StubKeychain: KeychainStore {
  let values = Mutex<[KeychainItem: Data]>([:])
  let writes = Mutex(0)
  let isLocked = Mutex(false)
  /// The one that cannot be removed.
  let keeps = Mutex<KeychainItem?>(nil)

  func read(_ item: KeychainItem) throws -> Data? {
    if isLocked.withLock({ $0 }) {
      throw KeychainError(status: -25308)
    }
    return values.withLock { $0[item] }
  }

  func write(_ new: Data, to item: KeychainItem) {
    values.withLock { $0[item] = new }
    writes.withLock { $0 += 1 }
  }

  func remove(_ item: KeychainItem) throws {
    if keeps.withLock({ $0 == item }) {
      throw KeychainError(status: -25308)
    }
    values.withLock { $0[item] = nil }
  }
}
