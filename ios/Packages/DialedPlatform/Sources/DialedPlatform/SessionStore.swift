public import DialedDomain
import Foundation

/// What a request on the runner's behalf carries. It prints as a placeholder,
/// so no log or crash report can hold one.
public struct SessionToken: Equatable, Sendable, CustomStringConvertible, CustomReflectable {
  /// What follows `Bearer` in the `Authorization` header.
  public let bearer: String

  /// Nothing for a blank one.
  public init?(_ bearer: String) {
    if bearer.isEmpty {
      return nil
    }
    self.bearer = bearer
  }

  public var description: String {
    "SessionToken(hidden)"
  }

  public var customMirror: Mirror {
    Mirror(self, children: [:])
  }
}

/// Whether someone is signed in, and how they stopped being.
public enum SessionState: Equatable, Sendable {
  case signedIn
  /// Nobody is, or they signed out here.
  case signedOut
  /// The server ended it: its year is up, or it was ended elsewhere. Sign-in
  /// is shown, and whatever was typed is kept (S-12).
  case expired
}

/// The one holder of the app's session, over the Keychain.
public actor SessionStore {
  /// Each change, for the one screen that swaps the app's root.
  public nonisolated let changes: AsyncStream<SessionState>
  /// Counts the times a runner signed in or out here. Work that began at an
  /// earlier count was for whoever it was then.
  public private(set) var turn = 0

  private let keychain: any KeychainStore
  private let announce: AsyncStream<SessionState>.Continuation
  private var held: SessionToken?

  public init(keychain: any KeychainStore) {
    self.keychain = keychain
    (changes, announce) = AsyncStream.makeStream(bufferingPolicy: .bufferingNewest(1))
  }

  /// The token to send, or nothing when nobody is signed in. Throws when the
  /// Keychain cannot be read yet: ask again, and do not show sign-in.
  public func token() throws -> SessionToken? {
    if let held {
      return held
    }
    held = try keychain.read(.session)
      .flatMap { String(bytes: $0, encoding: .utf8) }
      .flatMap(SessionToken.init)
    return held
  }

  /// The token for a send that began at `turn`. The check and the token are one
  /// step, so that nobody signs out or in between them.
  public func token(at began: Int?) throws -> SessionToken? {
    guard began == nil || began == turn else { throw SignInChanged() }
    return try token()
  }

  /// Whose session this is. It outlives one the server ended, so that the same
  /// runner can log in again over what they typed (S-12).
  public func account() throws -> Account? {
    try keychain.read(.account).flatMap { try? JSONDecoder().decode(Account.self, from: $0) }
  }

  /// Keeps what sign-in answered, and says whether it did. An answer to a
  /// sign-in that began before the last change changes nothing.
  @discardableResult
  public func signIn(
    _ token: SessionToken, as account: Account? = nil, begunAt began: Int? = nil
  ) throws -> Bool {
    guard began == nil || began == turn else { return false }
    // First, so that no session is ever beside another runner's account.
    try keep(account)
    try keep(token)
    turn += 1
    announce.yield(.signedIn)
    return true
  }

  /// Keeps what the server now says of whoever is signed in. A late answer
  /// about someone before them changes nothing.
  public func update(_ account: Account) throws {
    guard try token() != nil else { return }
    let known = try self.account()
    if known == nil || known?.id == account.id {
      try keep(account)
    }
  }

  /// Nobody will log in again over what was typed.
  public func forgetAccount() throws {
    try keep(nil as Account?)
  }

  /// Forgets the session on this device, and gives the token it had, for
  /// telling the server.
  @discardableResult
  public func signOut() throws -> SessionToken? {
    let ended = try token()
    try forget()
    turn += 1
    // The session is gone, so they are signed out in any case. The app's root
    // forgets the account again.
    try? forgetAccount()
    announce.yield(.signedOut)
    return ended
  }

  /// Keeps a token the server sent in place of `old`, unless someone has
  /// signed out or in since that request left.
  public func replace(_ old: SessionToken, with new: SessionToken) throws {
    guard try token() == old, new != old else { return }
    try keep(new)
  }

  /// The server no longer knows `token`. A late answer about an earlier one
  /// ends nothing.
  public func refused(_ token: SessionToken) throws {
    guard try self.token() == token else { return }
    try forget()
    announce.yield(.expired)
  }

  private func keep(_ token: SessionToken) throws {
    try keychain.write(Data(token.bearer.utf8), to: .session)
    held = token
  }

  private func keep(_ account: Account?) throws {
    if let account {
      try keychain.write(JSONEncoder().encode(account), to: .account)
    } else {
      try keychain.remove(.account)
    }
  }

  private func forget() throws {
    held = nil
    try keychain.remove(.session)
  }
}
