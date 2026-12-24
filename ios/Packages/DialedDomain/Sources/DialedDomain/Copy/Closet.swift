/// The words of the closet, which are the website's.
public enum ClosetCopy: String, CaseIterable, Sendable {
  case title = "Closet"
  case onePiece = "1 piece"
  case pieces = "{count} pieces"
  case empty = "Nothing in here yet"
  case emptyWhy = "Add what you run in most. Three pieces is enough to start."
  case addPiece = "Add a piece"
  case generic = "Generic"
  case reading = "Reading"
  case checking = "Checking"
  case checkingSaid = "Being checked, other runners can't see this photo"
  case noRuns = "No runs yet"
  case noVerdict = "No verdict yet"
  case connectionDropped = "Your connection dropped."
  case ourEndFailed = "Our end failed. Your closet is fine."
  // Finding a piece among many.
  case sort = "Sort"
  case group = "Group"
  case mostDialed = "Most dialed"
  case retireIt = "Retire?"
  case filter = "Filter"
  case filtered = "Filtered: "
  case all = "All"
  case any = "Any"
  case worksAt = "Works at"
  case lowest = "Lowest"
  case highest = "Highest"
  case coverage = "Coverage"
  case covered = "Covered"
  case partial = "Partial"
  case untested = "Untested"
  case retired = "Retired"
  case retiredCount = "Retired ({count})"
  case showRetired = "Show retired ({count})"
  case clearFilters = "Clear filters"
  case noMatch = "Nothing in your closet matches these filters."
  case stillGeneric = "{generic} of {count} pieces are still generic. Name the ones you reach for."

  case savedToday = "From today, {time}"
  case savedEarlier = "From {day}, {time}"
}

public extension CopyKey {
  static func closet(_ words: ClosetCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }

  /// "47 pieces".
  static func pieces(_ count: Int) -> String {
    count == 1 ? closet(.onePiece).text : closet(.pieces).text(count)
  }

  /// "From today, 6:12 AM", or "From Sat, Dec 19, 6:12 AM" for another day.
  static func savedCopy(from day: RunDay, today: RunDay) -> String {
    let words = day.prose == today.prose ? closet(.savedToday) : closet(.savedEarlier)
    return words.text.replacing("{day}", with: day.prose).replacing("{time}", with: day.clock)
  }
}

public extension ClosetPiece {
  /// "3/17 dialed" drawn, "3 of 17 runs dialed" said. A piece with no verdict
  /// says so.
  var dialed: Forms {
    guard let record else { return Forms(CopyKey.closet(.noRuns).text) }
    if record.judged == 0 {
      return Forms(CopyKey.closet(.noVerdict).text)
    }
    return Forms(
      shown: "\(record.dialed)/\(record.judged) dialed",
      said: "\(record.dialed) of \(Wording.counted(record.judged, "run")) dialed"
    )
  }
}
