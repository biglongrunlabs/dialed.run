/// The words of buttons and questions that no one feature owns.
public enum ActionCopy: String, CaseIterable, Sendable {
  case save = "Save"
  case saving = "Saving"
  case close = "Close"
  case done = "Done"
  case goOn = "Continue"
  case keepIt = "Keep it"
  case discard = "Discard"
  case discardQuestion = "Discard what you typed?"
  case keepEditing = "Keep editing"
  case cancel = "Cancel"
  case openSettings = "Open Settings"
  case logARun = "Log a run"
  case signOut = "Sign out"
  case signingOut = "Signing out"
  case signOutQuestion = "Sign out?"
  case stillSignedIn = "Still signed in"
  /// Said after a question that shows its answer, in the system's own words.
  case expanded = "Expanded"
  case collapsed = "Collapsed"
  /// Said after the name of whatever opens the website.
  case opensTheWeb = "opens the web"
}

public extension CopyKey {
  static func action(_ words: ActionCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }
}
