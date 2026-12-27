public import DialedDomain
public import Observation

/// The place over the posts where the feed says why it is not up to date
/// (owner, 2026-12-27). While that place is out of view nothing comes or goes
/// there: it would move the run being read, and VoiceOver would say something
/// about the top to someone further down.
@MainActor
@Observable
public final class NoticePlace {
  public struct Notice: Equatable, Sendable {
    public let cause: CopyKey
    /// How many reads had failed, so that a second one like the first is said.
    public let failures: Int
  }

  /// What is drawn there, and said when it comes.
  public private(set) var shown: Notice?
  /// Whether any of the place is in view, counting what is drawn there.
  public var isInView = true {
    didSet { settle() }
  }

  var latest: Notice? {
    didSet { settle() }
  }

  private func settle() {
    if isInView, shown != latest {
      shown = latest
    }
  }
}
