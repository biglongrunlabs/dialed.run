/// The one place each failure is answered (D-252). A screen reads this first,
/// and has words only for what is `here`.
public enum ProblemRoute: Equatable, Sendable {
  /// The session ended. The app's root shows Log in, and `Drafts.sending`
  /// sends the same thing again after it.
  case logIn
  /// Something is unfinished: new terms, or an account set to be deleted. The
  /// screen asks the root, which shows what.
  case gate
  /// The runner's email is not confirmed, which is done on the website.
  case confirmEmail
  /// Values of the request to mark, each where it is.
  case fields([Problem.Issue])
  /// The screen says it.
  case here
}

public extension APIFailure {
  var route: ProblemRoute {
    guard case let .refused(problem) = self else { return .here }
    switch problem.code {
    case .authRequired: return .logIn
    case .accountLeaving, .termsNotAccepted: return .gate
    case .emailUnconfirmed: return .confirmEmail
    case .invalidRequest where !problem.issues.isEmpty: return .fields(problem.issues)
    default: return .here
    }
  }
}
