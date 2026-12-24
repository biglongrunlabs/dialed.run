public import DialedDomain
public import Foundation

/// The server's part of the feed.
public protocol FeedSource: Sendable {
  /// The first page with no cursor, else the page after it.
  func feed(after cursor: String?) async throws -> FeedPage
  func units() async throws -> Units
}

/// The runs on this phone that are not logged yet.
public protocol WaitingRunSource: Sendable {
  /// The latest one the feed may still name, or nothing.
  func waitingRun() async -> ReadyRun?
}

/// A run on this phone that is ready to log.
public struct ReadyRun: Equatable, Sendable {
  /// Its workout in Apple Health.
  public let id: UUID
  /// Nothing when Health has none.
  public let distance: Distance?
  public let duration: RunDuration

  public init(id: UUID, distance: Distance?, duration: RunDuration) {
    self.id = id
    self.distance = distance
    self.duration = duration
  }
}
