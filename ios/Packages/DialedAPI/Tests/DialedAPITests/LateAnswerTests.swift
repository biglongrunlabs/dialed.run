@testable import DialedAPI
import DialedDomain
import DialedPlatform
import DialedTestSupport
import Foundation
import HTTPTypes
import Testing

/// Someone signs out or in while a call is on its way.
struct LateAnswerTests {
  private let server = StubServer()
  private let sessions = SessionStore(keychain: MemoryKeychain())
  private let client: DialedClient
  private let user = #"{"id": "u1", "email": "a@b.co", "emailConfirmed": true}"#
  private let account = """
  {"user": {"id": "u1", "email": "a@b.co", "emailConfirmed": false, "hasPassword": true}}
  """

  init() throws {
    client = try DialedClient(
      server: #require(URL(string: "https://api.test")), sessions: sessions, transport: server
    )
  }

  @Test func `the rest of a send does not leave under another sign-in`() async throws {
    try await sessions.signIn(#require(SessionToken("old")))
    server.answer = .init(body: account)
    let failure = await #expect(throws: SignInChanged.self) {
      try await SignInTurn.$current.withValue(sessions.turn) {
        _ = try await client.account()
        try await sessions.signIn(#require(SessionToken("next")))
        _ = try await client.account()
      }
    }
    #expect(failure?.endsSession == true)
    #expect(server.requests.map { $0.headerFields[.authorization] } == ["Bearer old"])
  }

  @Test(arguments: [nil, "next"])
  func `a sign-in answered after someone signed out or in is ended again`(next: String?) async throws {
    server.answer = .init(body: "{\"user\": \(user)}", headers: ["set-auth-token": "late"])
    let sessions = sessions
    server.during {
      if let next = next.flatMap(SessionToken.init) {
        _ = try? await sessions.signIn(next)
      } else {
        _ = try? await sessions.signOut()
      }
    }
    await #expect(throws: CancellationError.self) {
      try await client.signIn(email: "a@b.co", password: "secret")
    }
    #expect(try await sessions.token()?.bearer == next)
    #expect(try await sessions.account() == nil)
    #expect(server.requests.map(\.path) == ["/v1/auth/sign-in/email", "/v1/auth/sign-out"])
    #expect(server.requests.last?.headerFields[.authorization] == "Bearer late")
  }
}
