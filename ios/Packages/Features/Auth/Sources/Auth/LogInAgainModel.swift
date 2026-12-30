public import DialedDesignCore
public import DialedDomain
public import Observation

/// The session ended over something the runner had typed (iOS-2 item 12). They
/// log in again as themselves, or sign out and lose it. Their email may have
/// changed, so the app's root goes by the account's id.
@MainActor
@Observable
public final class LogInAgainModel {
  public let screen = ScreenID.logInAgain
  public let logIn: SignInModel
  /// "Sign out?" is open.
  public var isAsking = false
  public private(set) var signingOut = ControlModel()
  private let endSession: @MainActor () async throws -> Void

  /// `signOut` is the app's own.
  public init(
    _ account: Account, service: any SignInService,
    signOut endSession: @escaping @MainActor () async throws -> Void
  ) {
    logIn = SignInModel(service: service, email: account.email)
    self.endSession = endSession
  }

  public func askToSignOut() {
    isAsking = true
  }

  /// They said yes.
  public func signOut() async {
    guard signingOut.begin() else { return }
    do {
      try await endSession()
      signingOut.finish()
    } catch {
      signingOut.fail(because: CopyKey.auth(.ourEndFailed).text)
    }
  }
}
