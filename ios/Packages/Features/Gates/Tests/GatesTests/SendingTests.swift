import DialedDesignCore
import DialedDomain
import DialedPlatform
import Gates
import Testing

/// A save of two requests, with Log in between them.
@MainActor
final class SendingTests: GatePhone {
  /// Sends a piece and then its photo. The session ends after the piece, and
  /// `account` logs in on the sheet at once, before the root has seen it.
  private func save(
    in root: RootModel, _ sent: Sent, then account: Account
  ) -> Task<Void, any Error> {
    Task {
      try await root.drafts.sending {
        _ = try await sessions.token(at: SignInTurn.current)
        sent.lines.append("piece")
        if sent.lines.count == 1 {
          try await lapse()
          #expect(await reaches(.logInAgain(ana), root))
          try await sessions.signIn(#require(SessionToken("two")), as: account)
        }
        _ = try await sessions.token(at: SignInTurn.current)
        sent.lines.append("photo")
      }
    }
  }

  @Test func `the second request does not follow the first under someone else`() async throws {
    let root = root()
    let loop = try await typing(in: root)
    let sent = Sent()
    let ben = Account(id: "ben", email: "ben@example.com", isEmailConfirmed: true)
    let saving = save(in: root, sent, then: ben)
    await #expect(throws: CancellationError.self) { try await saving.value }
    #expect(sent.lines == ["piece"])
    await end(loop)
  }

  @Test func `the same runner's save starts again, and goes through`() async throws {
    let root = root()
    let loop = try await typing(in: root)
    let sent = Sent()
    try await save(in: root, sent, then: ana).value
    #expect(sent.lines == ["piece", "piece", "photo"])
    await end(loop)
  }
}

@MainActor
private final class Sent {
  var lines: [String] = []
}
