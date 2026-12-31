/// Everything on the phone that is one runner's, told together who is signed
/// in. Each is told, also when one before it failed. Then the first failure is
/// thrown, and the app tells them all again.
public struct RunOwners: RunOwnership {
  private let owners: [any RunOwnership]
  private let afterSignIn: @Sendable () -> Void

  /// `afterSignIn` is called once every one of them knows the runner.
  public init(_ owners: [any RunOwnership], afterSignIn: @escaping @Sendable () -> Void) {
    self.owners = owners
    self.afterSignIn = afterSignIn
  }

  public func signedIn(as runner: String) async throws {
    try await tellEach { try await $0.signedIn(as: runner) }
    afterSignIn()
  }

  public func hide() async throws {
    try await tellEach { try await $0.hide() }
  }

  public func forgetAll() async throws {
    try await tellEach { try await $0.forgetAll() }
  }

  private func tellEach(_ news: (any RunOwnership) async throws -> Void) async throws {
    var failure: (any Error)?
    for owner in owners {
      do {
        try await news(owner)
      } catch {
        failure = failure ?? error
      }
    }
    if let failure {
      throw failure
    }
  }
}
