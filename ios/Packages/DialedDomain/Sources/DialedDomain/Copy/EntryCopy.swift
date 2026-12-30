/// The words of one shared run, which are the website's.
public enum EntryCopy: String, CaseIterable, Sendable {
  case title = "Run"
  case own = "Your run"
  case someones = "{name}’s run"
  case kit = "Kit"
  case tags = "Tags"
  case tooMuch = "Too much"
  case notEnough = "Not enough"
  case noVerdict = "You didn’t log a verdict for this run. Add one?"
  case addVerdict = "Did it work?"
  case hidden = "Hidden while we check"
  case hiddenWhy = "Other runners can't see this while we look at it."
  case hiddenDelete = "You can still delete it."
  case report = "Report this entry"
  case changeOrDelete = "Change or delete this entry"
}

public extension CopyKey {
  static func entry(_ words: EntryCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }

  /// "@dana_k’s run".
  static func run(of name: String) -> String {
    entry(.someones).text.replacing("{name}", with: name)
  }
}

public extension WornPiece.Flag {
  var words: CopyKey {
    .entry(self == .tooMuch ? .tooMuch : .notEnough)
  }
}
