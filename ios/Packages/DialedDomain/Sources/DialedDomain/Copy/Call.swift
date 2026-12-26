/// The words of the Call that the server does not send, which are the
/// website's. Each case has the name of its line in the website's table
/// (`call/screen/words.ts`), and a golden file holds the two together.
public enum CallCopy: String, CaseIterable, Sendable {
  case title = "The Call"
  case noForecast = "No forecast"
  case noForecastBody = "There's no forecast for this hour, so this Call comes from all your runs."
  case whyNot = "Why not"
  case whyNotOne = "why-not"
  case whyNotMany = "why-nots"
  case noneCounted = "Verdicts count on runs with conditions. Yours so far have none."
  case coverage = "Your verdicts by temperature"
  case noneYet = "None yet"
  case runnersTitle = "Runners in these conditions"
  case effort = "Effort"
  case sheetTitle = "When"
  case day = "Day"
  case time = "Time"
  case now = "Now"
  case usual = "Usual"
  case otherTime = "Other time"
  case todayOnly = "Today only"
  case showHour = "Show this hour"
}

public extension CopyKey {
  static func call(_ words: CallCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }
}

public extension CallCopy {
  /// "2 more", said with what there is more of.
  static func more(_ count: Int) -> Forms {
    let subject = count == 1 ? CallCopy.whyNotOne : .whyNotMany
    return Forms(shown: "\(count) more", said: "\(count) more \(subject.rawValue)")
  }
}
