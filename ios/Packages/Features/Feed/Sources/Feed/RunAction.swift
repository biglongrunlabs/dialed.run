public import DialedDomain

/// What a runner can do with a shared run on the website: change their own, or
/// report another's. It is the last row of the run's own page, and what a press
/// and hold on its post repeats (iOS-1 item 7g).
public enum RunAction: Equatable, Sendable {
  case change
  case report

  init(isOwn: Bool) {
    self = isOwn ? .change : .report
  }

  public var name: CopyKey {
    switch self {
    case .change: .entry(.changeOrDelete)
    case .report: .entry(.report)
    }
  }

  func page(of run: String) -> RunWebPage {
    switch self {
    case .change: .run(id: run)
    case .report: .report(id: run)
    }
  }
}
