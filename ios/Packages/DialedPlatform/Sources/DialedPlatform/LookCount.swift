public import Observation

/// Counts the looks at Apple Health that have ended. A screen that shows a
/// waiting run reads it again when this moves on, so it never waits for a look.
@MainActor
@Observable
public final class LookCount {
  public private(set) var ended = 0

  public init() {}

  public func add() {
    ended += 1
  }
}
