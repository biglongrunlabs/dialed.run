public import Foundation

/// The words of a run on its way from Apple Health to the feed.
public enum RunsCopy: String, CaseIterable, Sendable {
  case finishedTitle = "What did you wear?"
  case finishedBody = "Your run is ready to log."
  case finishedHidden = "Run ready to log"

  case title = "Log a run"
  case offer = "Get your runs from Apple Health"
  case offerWhy = "Finish a run on your watch and it shows up here, ready for a kit."
  case setItUp = "Set it up"
  case byHand = "Enter a run by hand"
  case ready = "Ready to log"
  case indoor = "Indoor"
  case noneYet = "No runs to log yet"
  case noneYetWhy = "Your next run shows up here after you finish it. It can take a few minutes to reach your phone."
  case noneYetFinished = "Finished one and don't see it?"
  case noneYetCheck = "In Settings, open Health, then Data Access, and check that dialed.run can read workouts."
  case openSettings = "Open Settings"

  case healthTitle = "Your runs, from Apple Health"
  case healthAsks = "Apple Health asks what dialed.run may read."
  case healthSaves = "When you log a run, its time, distance and effort are saved to dialed.run."
  case healthChoice = "You choose who sees it."
  case workouts = "Workouts"
  case workoutsWhy = "To spot a finished run, and its time."
  case distance = "Distance"
  case distanceWhy = "To fill in how far you ran."
  case routes = "Workout routes"
  case routesWhy = "To look up the weather where you ran. We send a rough starting point, never the route."
  case effort = "Effort"
  case effortWhy = "A hard run feels warmer. The Call allows for it."
  case noticeTitle = "Know when a run is ready"
  case noticeWhy = "A notification after a run, so you log the kit while you still remember it."
  case noticeSays = "What it says"
  case noticeSaysWhy = "That a run is ready. Never how far, how fast or where."
  case noticeWhen = "When"
  case noticeWhenWhy = "After a run, and not for older ones. You can turn it off in Settings."

  case today = "Today, {time}"
  case yesterday = "Yesterday, {time}"
  case earlier = "{day}, {time}"
}

public extension CopyKey {
  static func runs(_ words: RunsCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }

  /// Sentences that are drawn and said as one paragraph.
  static func paragraph(_ sentences: RunsCopy...) -> CopyKey {
    CopyKey(sentences.map(\.rawValue).joined(separator: " "))
  }

  /// "Today, 6:04 AM", "Yesterday, 7:15 PM", or "Sat, Dec 19, 6:12 AM".
  static func startOf(_ run: RunDay, now: Date) -> String {
    let days = run.daysBefore(now)
    let words: RunsCopy = if days == 0 {
      .today
    } else if days == 1 {
      .yesterday
    } else {
      .earlier
    }
    return runs(words).text
      .replacing("{day}", with: run.prose)
      .replacing("{time}", with: run.clock)
  }
}
