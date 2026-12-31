/// The words of one piece's page, which are the website's.
public enum PieceCopy: String, CaseIterable, Sendable {
  case title = "Piece"
  case retired = "Retired"
  case shopPage = "Shop page"
  case edit = "Edit"
  case retire = "Retire"
  case unretire = "Unretire"
  case delete = "Delete"
  case wrong = "Wrong?"
  case worksAt = "Works at"
  case workedAt = "Worked at"
  case untested = "Untested"
  case checking = "Being checked"
  case checkingWhy = "Other runners can't see this photo until it's checked, usually within a day."
  case madeOf = "Made of"
  case composition = "Composition"
  case from = "from {site}"
  case labelledBy = "As labelled by {brand}"
  case logged = "{distance} logged"
  case gone = "That piece isn't in your closet. It may have been deleted."

  // What came of reading its link.
  case specsFrom = "Specs from {site}"
  case noSpecs = "No specs on {site}"
  case couldNotRead = "Couldn't read {site}"
  /// Said in place of `greyIsLent`: a listener cannot see grey.
  case someAreLent = "Some values are from {site}"
  /// Where the site may not be named, or is not known.
  case thePage = "the page"
  case theMakersPage = "the maker's page"
  case reading = "Reading the page"
  case readingTakes = "Usually under a minute"
  case mismatch = "Page doesn't match this piece"
  case checkTheLink = "Check the link"
  case notRead = "Not read"
  case addAModel = "Add a brand and model"
  case notReadYet = "Not read yet"
  case confirmToRead = "Confirm your email to read it"
  case tryingAgain = "Trying again today"
  case greyIsLent = "Grey values are from the page"

  // What it is made like.
  case light = "lightweight"
  case mid = "midweight"
  case heavy = "heavyweight"
  case windResistant = "wind resistant"
  case waterResistant = "water resistant"
  case reflective = "reflective trim"
  case hiViz = "hi-viz"
}

public extension PieceCopy {
  /// "midweight". Nothing for a weight this build does not know.
  static func weight(_ name: String) -> String? {
    let words: [String: PieceCopy] = ["light": .light, "mid": .mid, "heavy": .heavy]
    return words[name]?.rawValue
  }

  /// Plain says nothing, so it has no words.
  static func visibility(_ name: String) -> String? {
    let words: [String: PieceCopy] = ["reflective": .reflective, "hi_viz": .hiViz]
    return words[name]?.rawValue
  }
}

public extension CopyKey {
  static func piece(_ words: PieceCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }

  /// The words of a key that names a site, which write it as `{site}`.
  func text(site: String) -> String {
    text.replacing("{site}", with: site)
  }

  /// Drawn in capitals, but for the site, which keeps its own case: a domain is
  /// data.
  func capitals(site: String = "") -> Forms {
    Forms(shown: text.uppercased().replacing("{SITE}", with: site), said: text(site: site))
  }
}
