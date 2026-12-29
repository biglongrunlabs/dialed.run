/// One shared run in the feed.
public struct Post: Equatable, Identifiable, Sendable {
  /// The weather the run was in.
  public struct Conditions: Equatable, Sendable {
    public let range: TemperatureRange
    /// "Light rain": the provider's word, or the runner's.
    public let sky: String
    /// Whether the weather is Visual Crossing's, which is credited beside it.
    public let isProviders: Bool

    public init(range: TemperatureRange, sky: String, isProviders: Bool) {
      self.range = range
      self.sky = sky
      self.isProviders = isProviders
    }
  }

  /// The kit's id, which its page is asked for by.
  public let id: String
  /// Nothing for a runner who has none.
  public let handle: String?
  public let isOwn: Bool
  public let day: RunDay
  public let distance: Distance
  public let isIndoor: Bool
  /// The credit a run through Garmin carries.
  public let device: String?
  public let conditions: Conditions?
  /// Nothing before there is one, and for one this build does not know.
  public let verdict: Verdict?
  /// Each photo's id, in order.
  public let photos: [String]
  /// Hidden from other runners while a report is looked at. Only its own
  /// runner is ever sent one.
  public let isUnderReview: Bool

  public init(
    id: String, handle: String?, isOwn: Bool, day: RunDay, distance: Distance, isIndoor: Bool,
    device: String?, conditions: Conditions?, verdict: Verdict?, photos: [String],
    isUnderReview: Bool
  ) {
    self.id = id
    self.handle = handle
    self.isOwn = isOwn
    self.day = day
    self.distance = distance
    self.isIndoor = isIndoor
    self.device = device
    self.conditions = conditions
    self.verdict = verdict
    self.photos = photos
    self.isUnderReview = isUnderReview
  }
}

public extension Post.Conditions {
  /// "41° · Light rain" drawn, "41 degrees, Light rain" said.
  func forms(in unit: TempUnit) -> Forms {
    let range = range.forms(in: unit)
    return Forms(shown: "\(range.shown) · \(sky)", said: "\(range.said), \(sky)")
  }
}

/// A page of the runs of everyone the runner follows, and their own.
public struct FeedPage: Equatable, Sendable {
  public let posts: [Post]
  /// Asks for the page after this one. Nothing on the last.
  public let next: String?
  public let following: Int

  public init(posts: [Post], next: String?, following: Int) {
    self.posts = posts
    self.next = next
    self.following = following
  }
}
