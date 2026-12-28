import DialedAPI
import DialedDomain
import Foundation
import Testing

struct ReadFailureTests {
  private struct Unknown: Error {}

  @Test func `a cancelled read is no failure`() {
    #expect(ReadFailure(CancellationError()) == nil)
  }

  @Test func `no signal is the connection, and the rest is our end`() {
    #expect(ReadFailure(APIFailure.unreachable)?.cause == .failure(.connectionDropped))
    #expect(ReadFailure(APIFailure.unreadable(status: 500))?.cause == .failure(.ourEnd))
    #expect(ReadFailure(Unknown())?.cause == .failure(.ourEnd))
    #expect(ReadFailure(APIFailure.unreachable)?.isUnfinished == false)
  }

  @Test(arguments: [
    ("TERMS_NOT_ACCEPTED", true), ("ACCOUNT_LEAVING", true), ("INTERNAL", false),
    ("AUTH_REQUIRED", false)
  ])
  func `a refusal says whether something is unfinished`(code: String, isUnfinished: Bool) {
    let body = #"{"code":"\#(code)","status":403,"title":"No"}"#
    let refusal = APIFailure(
      status: 403, contentType: "application/problem+json", body: Data(body.utf8)
    )
    #expect(ReadFailure(refusal)?.isUnfinished == isUnfinished)
    #expect(ReadFailure(refusal)?.cause == .failure(.ourEnd))
  }
}
