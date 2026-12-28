/// The sign-in that what is being sent began under. A request made inside it
/// leaves under that sign-in, or not at all.
public enum SignInTurn {
  /// Nothing outside such a send.
  @TaskLocal public static var current: Int?
}

/// Someone signed out or in since the send began, so the rest of it did not
/// leave. The same runner may be back, and then it can all be sent again.
public struct SignInChanged: SessionEnding, Equatable {
  public let endsSession = true

  public init() {}
}
