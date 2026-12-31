public import DialedDomain

/// What a form asks before it goes, in the system's own sheet: when it is
/// closed, or when something outside it leads away.
public struct CloseQuestion: Equatable, Sendable {
  public let text: String
  /// What the app does after it, where that is something.
  public let note: String?
  /// The button that leaves.
  public let button: CopyKey

  /// What the form holds is lost.
  public init(_ question: CopyKey) {
    text = question.text
    note = nil
    button = .action(.discard)
  }

  /// A try may have landed, so nothing is said to be lost.
  public init(mayBeSaved note: String?) {
    text = CopyKey.log(.mayBeSavedQuestion).text
    self.note = note
    button = .action(.close)
  }
}
