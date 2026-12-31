import DialedAPI
import DialedDomain

/// What a failed read of the closet means to its screens.
extension Error {
  var closetCause: CopyKey {
    self as? APIFailure == .unreachable ? .failure(.connectionDropped) : .closet(.ourEndFailed)
  }

  var isNotFound: Bool {
    refusal == .notFound
  }

  /// There is something the runner must finish first, which the app's root
  /// shows.
  var isUnfinished: Bool {
    refusal == .termsNotAccepted || refusal == .accountLeaving
  }

  private var refusal: ProblemCode? {
    guard case let .refused(problem) = self as? APIFailure else { return nil }
    return problem.code
  }
}
