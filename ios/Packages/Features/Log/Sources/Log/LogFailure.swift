public import DialedDesignCore
import DialedAPI
import DialedDomain
import DialedPlatform

/// Why a step could not go on, in the runner's words.
public struct LogFailure: Equatable, Sendable {
  public let cause: String
  /// Whether asking again could work.
  public let canRetry: Bool

  private init(cause: String, canRetry: Bool) {
    self.cause = cause
    self.canRetry = canRetry
  }

  init(_ words: LogCopy, canRetry: Bool = true) {
    self.init(cause: CopyKey.log(words).text, canRetry: canRetry)
  }

  /// The run changed elsewhere, and fewer can see it than were asked for.
  init(changedTo audience: WritableAudience) {
    self.init(cause: CopyKey.log(.changedAudience).naming(audience), canRetry: true)
  }

  init(_ error: any Error) {
    guard case let .refused(problem) = error as? APIFailure else {
      self.init(error as? APIFailure == .unreachable ? .connectionDropped : .ourEndFailed)
      return
    }
    switch problem.code {
    case .notFound: self.init(.cannotLog, canRetry: false)
    case .conflict: self.init(.changed)
    default: self.init(.ourEndFailed)
    }
  }

  /// Two refusals of a run that no retry gets past (iOS-2 item 28).
  init(sendingRun error: any Error) {
    switch error {
    case RunRefusal.conflict: self.init(.cannotLog, canRetry: false)
    case let RunRefusal.dailyLimit(count):
      self.init(cause: CopyKey.log(.dayIsFull).text(count), canRetry: false)
    default: self.init(error)
    }
  }
}

func problemCode(of error: any Error) -> ProblemCode? {
  guard case let .refused(problem) = error as? APIFailure else { return nil }
  return problem.code
}

/// Whether what was sent may have been saved, though this is what came back.
func mayHaveLanded(_ error: any Error) -> Bool {
  // Someone signed out or in before it left the phone.
  if error is SignInChanged {
    return false
  }
  return switch error as? APIFailure {
  case .locked: false
  case let .refused(problem):
    problem.code == .internalError || problem.code == .upstreamUnavailable
  case .none, .unreachable, .unreadable: true
  }
}

/// What every step needs from the app.
public struct LogContext: Sendable {
  let service: any LogService
  /// What is sent goes through it, so that a session that ends on the way is
  /// logged in to again and the same thing is sent (S-12).
  let drafts: Drafts
  let owed: OwedAudiences
  /// The flow reads the runner's own before it draws a step.
  var units = Units(temperature: .fahrenheit, distance: .miles)
  /// Asks the app's root what is unfinished, for a refusal that says
  /// something is.
  let askGate: @MainActor @Sendable () async -> Void
  let pause: @Sendable (Duration) async throws -> Void

  public init(
    service: any LogService, drafts: Drafts, owed: OwedAudiences,
    askGate: @escaping @MainActor @Sendable () async -> Void,
    pause: @escaping @Sendable (Duration) async throws -> Void
  ) {
    self.service = service
    self.drafts = drafts
    self.owed = owed
    self.askGate = askGate
    self.pause = pause
  }

  /// The root answers a refusal about the account, over whatever is shown.
  func notice(_ error: any Error) async {
    let code = problemCode(of: error)
    if code == .termsNotAccepted || code == .accountLeaving {
      await askGate()
    }
  }
}
