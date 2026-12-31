public import DialedDomain
public import DialedMedia
import Foundation

/// One post in the feed, in the words it is drawn and said in.
public struct PostTile: Equatable, Identifiable, Sendable {
  public let id: String
  /// "@dana_k", or "A runner" for one with no username.
  public let name: String
  /// Drawn where a picture of the runner would be.
  public let initial: String
  /// "2h ago", and "You" after it on the runner's own.
  public let posted: Forms
  public let device: String?
  public let tag: Forms?
  public let verdict: Verdict?
  /// The first photo; the run's own page has the rest.
  public let photo: PhotoAddress?
  public let place: PhotoPlace?
  public let distance: Forms
  public let conditions: Forms?
  /// Said in place of the weather, on a run indoors that has none.
  public let indoor: CopyKey?
  public let isCredited: Bool
  public let action: RunAction

  init(_ post: Post, in units: Units, at now: Date) {
    id = post.id
    let runner = CopyKey.feed(.someRunner).text
    name = post.handle.map { "@\($0)" } ?? runner
    initial = (post.handle ?? runner).prefix(1).uppercased()
    posted = Self.posted(post, at: now)
    device = post.device
    tag = post.isUnderReview
      ? Forms(shown: CopyKey.feed(.underReview).text, said: CopyKey.feed(.underReviewSaid).text)
      : nil
    verdict = post.verdict
    photo = post.firstPhoto
    place = photo.map { _ in PhotoPlace(0, of: post.photos.count) }
    distance = post.distance.forms(in: units.distance)
    conditions = post.conditions?.forms(in: units.temperature)
    indoor = post.conditions == nil && post.isIndoor ? .feed(.indoor) : nil
    isCredited = post.conditions?.isProviders == true
    action = RunAction(isOwn: post.isOwn)
  }

  /// The whole card, as one stop.
  public var said: String {
    let parts = [
      name, posted.said, device, tag?.said, verdict.map(CopyKey.said), place?.counter?.said,
      distance.said, conditions?.said, indoor?.text
    ]
    return parts.compactMap(\.self).joined(separator: ", ")
  }

  private static func posted(_ post: Post, at now: Date) -> Forms {
    let when = post.day.posted(at: now)
    guard post.isOwn else { return when }
    let own = CopyKey.feed(.own).text
    return Forms(shown: "\(when.shown)\u{A0}· \(own)", said: "\(when.said), \(own)")
  }
}

extension Post {
  /// The one its card shows.
  var firstPhoto: PhotoAddress? {
    photos.first.map { .kit(id: id, photo: $0) }
  }
}
