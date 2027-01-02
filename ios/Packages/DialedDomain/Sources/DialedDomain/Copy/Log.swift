/// The words of logging a run: how far, the kit, the verdict and Noted. They
/// are the website's.
public enum LogCopy: String, CaseIterable, Sendable {
  // How far.
  case thisRun = "This run"
  case distance = "Distance ({unit})"
  case howFar = "How far did you go?"
  case next = "Next"
  case sending = "Sending"
  case notSent = "Not sent"

  // The kit.
  case kitTitle = "What did you wear?"
  case mostLikely = "Most likely"
  case mostLikelyFrom = "Most likely · from"
  case mostLikelyFromSaid = "Most likely, from"
  case thatsIt = "That's it"
  case change = "Change"
  case checking = "Checking what you wore"
  case noUsualKit = "No usual kit at {feels} yet."
  case noUsualKitWhy = "Pick what you wore. After a few runs here, we'll suggest it."
  case noWeather = "No weather on this run, so no suggestion."
  case onItsWay = "Suggestion comes with the weather · usually under a minute."
  case onItsWaySaid = "Suggestion comes with the weather, usually under a minute."
  case fromTheCloset = "From the closet"
  case orFromTheCloset = "Or pick from the closet"
  case showing = "Showing {shown} of {total}"
  case matching = "{matches} of {total} match"
  case matchesConditions = "Matches conditions"
  case pickedOutside = "Picked · outside {feels}"
  case pickedOutsideSaid = "Picked, outside {feels}"
  case picked = "{count} picked"
  case all = "All"
  case hiddenByFilter = "Hidden by the filter · {count}"
  case hiddenByFilterSaid = "Hidden by the filter, {count}"
  case search = "Search"
  case tops = "Tops"
  case bottoms = "Bottoms"
  case outer = "Outer"
  case handsHead = "Hands / head"
  case shoes = "Shoes"
  case socksExtras = "Socks / extras"
  case pickOne = "Pick at least one piece."
  case kitNext = "Next — did it work?"
  case attaching = "Attaching"
  case nothingAttached = "Nothing attached"
  /// The kit is on, and a change of it is not.
  case notSaved = "Not saved"
  case notNow = "Not now — leave it in the queue."

  // The verdict.
  case question = "Did it work?"
  case askFeel = "Say how the kit felt."
  case fiveStates = "Five states."
  case history = "Your history in this band:"
  case noHistory = "No runs in this band yet."
  case noHistorySaid = "No runs in {band} yet."
  case specificsOptional = "Anything specific? · optional"
  case specificsOptionalSaid = "Anything specific?, optional"
  case specifics = "Anything specific?"
  case optionalLine = "Optional"
  case tags = "Tags"
  case more = "More"
  case fine = "Fine"
  case tooMuch = "Too much"
  case notEnough = "Not enough"
  case effort = "Effort"
  case effortOptional = "Effort · optional"
  case effortOptionalSaid = "Effort, optional"
  case fromWatch = "From your watch · rated {count} of 10"
  case fromWatchSaid = "From your watch, rated {count} of 10"
  case effortWhy = "You run warmer the harder you go. Next time, the Call allows for it."
  case easy = "Easy"
  case steady = "Steady"
  case workout = "Workout"
  case race = "Race"
  case audience = "Who sees this run"
  case onlyYou = "Private"
  case shared = "Shared"
  case open = "Public"
  case onlyYouWhy = "Only you."
  case sharedWhy = "Runners signed in to dialed.run."
  case openWhy = "Anyone with the link, no sign-in. Never when or where you ran."
  case openPreviews = """
  Sites that already showed a preview of the link, like Reddit, iMessage or Slack, keep their own \
  copy. Making it shared or private later can't take that back.
  """
  case notShown = "Other runners won't see this run."
  case notShownButCounts = """
  Other runners won't see this run. Its kit and verdict still count, anonymously, in the guides.
  """
  case changeCounting = "Change whether runs count in the guides"
  case confirmEmail = "Confirm your email"
  case confirmEmailLine = "Confirm your email to share. This run saves private."
  case logIt = "Log it"
  case logging = "Logging"

  // Noted.
  case noted = "Noted"
  case notedCount = "{name} is now {worn} of {total} in {band}."
  case notedCountSaid = "{name} is now on {worn} of {total} runs in {band}."
  case notedNoWeather = "Logged. No weather came with this run, so no temperature record moved."
  case notedNoKit = "Logged. No kit on this run, so no garment record moved."

  // Closing with something chosen (owner, 2026-12-24).
  case discardPicks = "Discard your picks?"
  case discardAnswers = "Discard your answers?"

  // A try whose answer was lost (owner, 2026-12-25).
  case mayBeSaved = "It may have saved"
  case mayBeSavedQuestion = "This may already be saved. Close anyway?"
  case narrowsLater = "If it did save, we'll change it to {audience} when you're back online."
  case changedAudience = "This changed since you loaded it. It's now {audience}."

  // What stops it.
  case connectionDropped = "Your connection dropped."
  case ourEndFailed = "Our end failed. Try again in a moment."
  case cannotLog = """
  This run can't be logged. It may have been deleted, or belong to another account.
  """
  case dayIsFull = "That's {count} runs today. You can log more tomorrow."
  case changed = "This changed since you loaded it."
}

public extension CopyKey {
  static func log(_ words: LogCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }
}
