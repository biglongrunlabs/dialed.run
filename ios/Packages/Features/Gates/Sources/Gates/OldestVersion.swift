import DialedDomain
import Foundation

/// The oldest version of the app the server still answers, against this
/// build's own. It is this phone's, whoever is signed in.
struct OldestVersion {
  /// What the server named at this start.
  private enum Answer {
    /// Nothing yet, so what it said at an earlier one holds.
    case none
    case named(String?)
  }

  private let kept: KeptWord
  /// Nothing for a build whose version cannot be read, which is never too old.
  private let version: AppVersion?
  private var answer = Answer.none

  init(file: URL, version: AppVersion?) {
    kept = KeptWord(file: file)
    self.version = version
  }

  var isTooOld: Bool {
    let oldest =
      switch answer {
      case .none: kept.read()
      case let .named(word): word
      }
    return version?.isTooOld(minimum: oldest) == true
  }

  /// The server named one, or said there is none.
  mutating func said(_ named: String?) {
    kept.keep(named)
    answer = .named(named)
  }
}
