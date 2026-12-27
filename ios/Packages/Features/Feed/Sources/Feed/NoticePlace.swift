public import DialedDomain
public import Observation

/// Why the feed is not up to date.
public struct FeedNotice: Equatable, Sendable {
  public let cause: CopyKey
  /// How many reads had failed, so that a second one like the first is said.
  public let failures: Int
}

/// An end of the feed, and what is drawn there about it (owner, 2026-12-27).
/// While the place is out of view nothing in it changes: over the posts that
/// would move the run being read, and VoiceOver would say something about an
/// end of the feed to someone who is not there.
@MainActor
@Observable
public final class NoticePlace<Notice: Equatable> {
  /// What is drawn there, and said when it comes.
  public private(set) var shown: Notice
  /// Whether any of the place is in view, counting what is drawn there.
  public var isInView: Bool {
    didSet { settle() }
  }

  var latest: Notice {
    didSet { settle() }
  }

  init(_ notice: Notice, isInView: Bool) {
    shown = notice
    latest = notice
    self.isInView = isInView
  }

  private func settle() {
    if isInView, shown != latest {
      shown = latest
    }
  }
}
