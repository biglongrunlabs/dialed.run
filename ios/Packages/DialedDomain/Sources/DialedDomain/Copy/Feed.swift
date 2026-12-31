/// The words of the feed, which are the website's.
public enum FeedCopy: String, CaseIterable, Sendable {
  case title = "Feed"
  case findARunner = "Find a runner"
  case nobodyYet = "Nobody yet"
  case nobodyPosted = "Nobody you follow has posted yet."
  case noneShared = "The runners you follow haven’t shared a run yet."
  case followSomeone = "Follow runners you already know by their username."
  case showMore = "Show more"
  case showingMore = "Showing more"
  case notMore = "Couldn't load more"
  case end = "That's everyone you follow"
  case someRunner = "A runner"
  case own = "You"
  case indoor = "Indoor"
  case underReview = "Under review"
  case underReviewSaid = "Under review, other runners can't see this"
  /// Said before a verdict, which beside a temperature could be the weather.
  case verdictSaid = "Verdict: {verdict}"
  case readyToLog = "{run} today is ready to log"
}

public extension CopyKey {
  static func feed(_ words: FeedCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }

  /// "Verdict: A bit warm".
  static func said(_ verdict: Verdict) -> String {
    feed(.verdictSaid).text.replacing("{verdict}", with: verdict.label)
  }

  /// "6.2 mi today is ready to log", or "48:12 today is ready to log" for a
  /// run Health has no distance for (iOS-1 items 10g and 23).
  static func readyToLog(_ distance: Distance?, _ duration: RunDuration, in unit: DistanceUnit) -> Forms {
    let run = distance?.forms(in: unit) ?? Forms(shown: duration.clock, said: duration.spoken)
    let words = feed(.readyToLog).text
    return Forms(
      shown: words.replacing("{run}", with: run.shown), said: words.replacing("{run}", with: run.said)
    )
  }
}
