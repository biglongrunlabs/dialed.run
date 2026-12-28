import DialedDomain
import Testing

struct SignInTurnTests {
  @Test func `a request made outside a save belongs to no sign-in`() {
    #expect(SignInTurn.current == nil)
  }

  @Test func `what is sent inside a save belongs to the sign-in it began in`() async {
    let seen = await SignInTurn.$current.withValue(4) {
      await Task { SignInTurn.current }.value
    }
    #expect(seen == 4)
    #expect(SignInTurn.current == nil)
  }

  @Test func `a changed sign-in is the end of the session`() {
    #expect(SignInChanged().endsSession)
  }
}
