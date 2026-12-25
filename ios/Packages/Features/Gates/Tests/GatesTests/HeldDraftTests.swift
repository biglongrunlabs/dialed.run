import DialedDesignCore
import DialedDomain
import DialedPlatform
import Gates
import Testing

/// What the root does over a form that holds something typed (S-12).
@MainActor
final class HeldDraftTests: GatePhone {
  private let ana = Account(id: "ana", email: "ana@example.com", isEmailConfirmed: true)
  private let form = DraftHold()

  /// The app's loop over a form with something typed in it.
  private func typing(in root: RootModel) async throws -> Task<Void, Never> {
    let earlier = SessionStore(keychain: keychain)
    try await earlier.signIn(#require(SessionToken("one")), as: ana)
    let loop = Task { await root.run() }
    #expect(await reaches(.home, root))
    // The runs are told whose they are beside the gate.
    await settle()
    root.drafts.hold(form, hasWork: true)
    return loop
  }

  private func lapse(_ bearer: String = "one") async throws {
    try await sessions.refused(#require(SessionToken(bearer)))
  }

  private func end(_ loop: Task<Void, Never>) async {
    loop.cancel()
    await loop.value
  }

  @Test func `a session that ends leaves the form where it is, under Log in`() async throws {
    let root = root()
    let loop = try await typing(in: root)
    try await lapse()
    #expect(await reaches(.logInAgain(ana), root))
    #expect(root.base == .home)
    #expect(root.over == .logInAgain(ana))
    #expect(root.drafts.cover == .logIn)
    #expect(await runs.calls == ["signed in as ana"])
    #expect(forgotten.count == 0)
    await end(loop)
  }

  /// Is refused until someone holds the token "two", and counts what gets through.
  private func save(_ root: RootModel, _ sent: Counter) -> Task<Void, any Error> {
    let sessions = sessions
    return Task {
      try await root.drafts.sending {
        guard try await sessions.token()?.bearer == "two" else { throw Ended() }
        sent.add()
      }
    }
  }

  @Test(arguments: ["ana@example.com", "new@example.com"])
  func `the same account carries on and sends once, also with a new email`(email: String) async throws {
    let root = root()
    let loop = try await typing(in: root)
    let sent = Counter()
    let saving = save(root, sent)
    await settle()
    try await lapse()
    #expect(await reaches(.logInAgain(ana), root))
    let back = Account(id: "ana", email: email, isEmailConfirmed: true)
    try await sessions.signIn(#require(SessionToken("two")), as: back)
    try await saving.value
    #expect(sent.count == 1)
    #expect(await reaches(.home, root))
    #expect(root.drafts.cover == nil)
    #expect(root.drafts.isHeld)
    #expect(root.over == .logInAgain(ana))
    #expect(forgotten.count == 0)
    await end(loop)
  }

  @Test func `a form whose work is saved meanwhile stays under Log in, which still works`() async throws {
    let root = root()
    let loop = try await typing(in: root)
    try await lapse()
    #expect(await reaches(.logInAgain(ana), root))
    root.drafts.hold(form, hasWork: false)
    #expect(root.base == .home)
    try await sessions.signIn(#require(SessionToken("two")), as: ana)
    #expect(await reaches(.home, root))
    #expect(root.drafts.cover == nil)
    #expect(forgotten.count == 0)
    await end(loop)
  }

  @Test func `signing out instead is a sign-out like any other`() async throws {
    let root = root()
    let loop = try await typing(in: root)
    try await lapse()
    #expect(await reaches(.logInAgain(ana), root))
    try await root.signOut()
    #expect(await reaches(.logIn, root))
    #expect(!root.drafts.isHeld)
    #expect(root.base == .logIn)
    #expect(try await sessions.account() == nil)
    #expect(forgotten.count == 1)
    await end(loop)
  }

  @Test func `a different account sends nothing, and the form is gone`() async throws {
    let root = root()
    let loop = try await typing(in: root)
    let sent = Counter()
    let saving = save(root, sent)
    await settle()
    try await lapse()
    #expect(await reaches(.logInAgain(ana), root))
    let ben = Account(id: "ben", email: "ana@example.com", isEmailConfirmed: true)
    service.runner(.success("ben"))
    try await sessions.signIn(#require(SessionToken("two")), as: ben)
    await #expect(throws: CancellationError.self) { try await saving.value }
    #expect(sent.count == 0)
    #expect(await reaches(.home, root))
    #expect(!root.drafts.isHeld)
    #expect(forgotten.count == 1)
    await settle()
    #expect(await runs.calls == ["signed in as ana", "hide", "signed in as ben"])
    await end(loop)
  }

  @Test func `a different account does not go in over runs that could not be hidden`() async throws {
    let root = root()
    let loop = try await typing(in: root)
    try await lapse()
    #expect(await reaches(.logInAgain(ana), root))
    await runs.fail(with: CancellationError())
    let ben = Account(id: "ben", email: "ben@example.com", isEmailConfirmed: true)
    try await sessions.signIn(#require(SessionToken("two")), as: ben)
    #expect(await reaches(.starting, root))
    await settle()
    #expect(root.screen == .starting)
    #expect(try await sessions.token() == nil)
    await runs.fail(with: nil)
    await root.askAgain()
    #expect(root.screen == .logIn)
    await end(loop)
  }

  @Test(arguments: [true, false])
  func `with nothing typed, or nobody known, it is the ordinary Log in`(isTyped: Bool) async throws {
    let root = root()
    let loop = try await typing(in: root)
    root.drafts.hold(form, hasWork: isTyped)
    if isTyped {
      try await sessions.forgetAccount()
    }
    try await lapse()
    #expect(await reaches(.logIn, root))
    #expect(!root.drafts.isHeld)
    #expect(try await sessions.account() == nil)
    await end(loop)
  }

  @Test func `a gate lies over the form, and goes again`() async throws {
    let root = root()
    let loop = try await typing(in: root)
    service.answer(.needsTerms)
    await root.askAgain()
    #expect(root.screen == .finishFirst(.terms))
    #expect(root.base == .home)
    #expect(root.over == .finishFirst(.terms))
    #expect(root.drafts.cover == .gate)
    service.answer(.open)
    await root.askAgain()
    #expect(root.base == .home)
    #expect(root.drafts.cover == nil)
    #expect(root.drafts.isHeld)
    await end(loop)
  }

  @Test func `with nothing typed a gate takes the app's place`() async throws {
    service.answer(.needsTerms)
    let root = try await started()
    root.drafts.hold(form, hasWork: false)
    #expect(root.base == .finishFirst(.terms))
    #expect(root.drafts.cover == nil)
  }

  @Test func `a version too old lies over the form, until the server takes it back`() async throws {
    let root = root()
    let loop = try await typing(in: root)
    service.oldest(.success("2.0.0"))
    await root.askAgain()
    #expect(root.screen == .update)
    #expect(root.base == .home)
    let release = hold()
    service.oldest(.success(nil))
    let asked = Task { await root.askAgain() }
    #expect(await reaches(.home, root))
    #expect(root.drafts.isHeld)
    release.finish()
    await asked.value
    await end(loop)
  }

  @Test func `a version turning out too old waits until the runner logged in again`() async throws {
    let root = root()
    let loop = try await typing(in: root)
    try await lapse()
    #expect(await reaches(.logInAgain(ana), root))
    service.oldest(.success("2.0.0"))
    await root.askAgain()
    #expect(root.screen == .logInAgain(ana))
    try await sessions.signIn(#require(SessionToken("two")), as: ana)
    #expect(await reaches(.update, root))
    #expect(root.base == .home)
    await end(loop)
  }

  @Test func `an answer asked for before the session ended changes nothing`() async throws {
    let root = root()
    let loop = try await typing(in: root)
    service.answer(.needsTerms)
    let release = hold()
    let asked = Task { await root.askAgain() }
    await settle()
    try await lapse()
    #expect(await reaches(.logInAgain(ana), root))
    release.finish()
    await asked.value
    #expect(root.screen == .logInAgain(ana))
    await end(loop)
  }
}

private struct Ended: SessionEnding {
  let endsSession = true
}
