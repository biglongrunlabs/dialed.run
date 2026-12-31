public import DialedDomain

/// What the server says of a run already sent.
public protocol RunSource: Sendable {
  /// Nothing for a run that is not there, as when it was deleted on the web.
  func run(_ id: RunID) async throws -> ServerRun?
}

public struct ServerRun: Equatable, Sendable {
  public let distance: Distance
  public let kitID: String?
  public let hasVerdict: Bool

  public init(distance: Distance, kitID: String?, hasVerdict: Bool) {
    self.distance = distance
    self.kitID = kitID
    self.hasVerdict = hasVerdict
  }
}
