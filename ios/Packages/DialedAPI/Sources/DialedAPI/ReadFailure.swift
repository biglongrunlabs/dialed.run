public import DialedDomain

/// Why a screen could not read what it shows.
public struct ReadFailure: Equatable, Sendable {
  /// The part the runner is told.
  public let cause: CopyKey
  /// Whether something has to be finished first, which the app's root knows
  /// how to ask for.
  public let isUnfinished: Bool

  /// Nothing for a read that was cancelled: the screen went away, or the
  /// runner did.
  public init?(_ error: any Error) {
    if error is CancellationError {
      return nil
    }
    let failure = error as? APIFailure
    cause = .failure(failure == .unreachable ? .connectionDropped : .ourEnd)
    if case let .refused(problem) = failure {
      isUnfinished = [.termsNotAccepted, .accountLeaving].contains(problem.code)
    } else {
      isUnfinished = false
    }
  }
}
