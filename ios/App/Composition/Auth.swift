import Auth
import DialedDomain
import Gates

extension CompositionRoot {
  func signInModel() -> SignInModel {
    SignInModel(service: services)
  }

  func logInAgainModel(_ account: Account, root: RootModel) -> LogInAgainModel {
    LogInAgainModel(account, service: services) { try await root.signOut() }
  }
}
