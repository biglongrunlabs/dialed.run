import Auth
import DialedDesignCore
import DialedDomain
import Testing

@MainActor
struct LogInAgainModelTests {
  private let service = ToldService()
  private let ana = Account(id: "u1", email: "ana@example.com", isEmailConfirmed: true)

  private func model(signOut: @escaping @MainActor () async throws -> Void = {}) -> LogInAgainModel {
    LogInAgainModel(ana, service: service, signOut: signOut)
  }

  @Test func `an email that has changed since can be changed here`() async {
    let model = model()
    model.logIn.email = "new@example.com"
    model.logIn.password = "secret"
    await model.logIn.submit()
    #expect(service.sent == [["new@example.com", "secret"]])
  }

  @Test func `the email is filled in, and only a password is left to type`() async {
    let model = model()
    #expect(model.screen == .logInAgain)
    #expect(model.logIn.email == "ana@example.com")
    model.logIn.password = "secret"
    await model.logIn.submit()
    #expect(service.sent == [["ana@example.com", "secret"]])
  }

  @Test func `signing out is asked first`() {
    let model = model { Issue.record("signed out unasked") }
    #expect(!model.isAsking)
    model.askToSignOut()
    #expect(model.isAsking)
  }

  @Test func `a sign-out the phone refuses says so, and can be pressed again`() async {
    let phone = Phone()
    phone.isRefusing = true
    let model = model(signOut: phone.signOut)
    await model.signOut()
    #expect(model.signingOut.failure?.cause == "Our end failed. Try again in a moment.")
    phone.isRefusing = false
    await model.signOut()
    #expect(phone.ended == 1)
    #expect(model.signingOut.failure == nil)
    #expect(!model.signingOut.isSending)
  }

  @Test func `a second press while it is on its way does nothing`() async {
    let phone = Phone()
    let model = model(signOut: phone.signOut)
    phone.during = { await model.signOut() }
    await model.signOut()
    #expect(phone.ended == 1)
  }
}

/// Signs out as told, and counts.
@MainActor
private final class Phone {
  var isRefusing = false
  var during: (@MainActor () async -> Void)?
  private(set) var ended = 0

  func signOut() async throws {
    if isRefusing {
      throw CancellationError()
    }
    ended += 1
    await during?()
  }
}
