import Auth
import DialedAPI
import DialedDomain
import Foundation
import Synchronization

/// Answers as told, and keeps what it was sent.
final class ToldService: SignInService {
  private struct State {
    var failure: (any Error)?
    var sent: [[String]] = []
    var during: (@Sendable () async -> Void)?
  }

  private let state = Mutex(State())

  var sent: [[String]] {
    state.withLock(\.sent)
  }

  func fail(with failure: (any Error)?) {
    state.withLock { $0.failure = failure }
  }

  func during(_ work: @escaping @Sendable () async -> Void) {
    state.withLock { $0.during = work }
  }

  func signIn(email: String, password: String) async throws -> Account {
    let (failure, during) = state.withLock { state in
      state.sent.append([email, password])
      return (state.failure, state.during)
    }
    await during?()
    if let failure {
      throw failure
    }
    return Account(id: "u1", email: email, isEmailConfirmed: false)
  }
}

func refused(_ code: String, issues: String = "[]") -> APIFailure {
  let body = #"{"code":"\#(code)","status":400,"title":"No","issues":\#(issues)}"#
  return APIFailure(status: 400, contentType: "application/problem+json", body: Data(body.utf8))
}
