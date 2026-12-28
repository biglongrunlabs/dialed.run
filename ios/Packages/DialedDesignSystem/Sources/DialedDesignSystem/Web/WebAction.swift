public import DialedDomain

/// Something the website does, offered in a menu.
public struct WebAction {
  let words: CopyKey
  let isDestructive: Bool
  let action: () -> Void

  /// iOS colours an action that `isDestructive`.
  public init(_ words: CopyKey, isDestructive: Bool, action: @escaping () -> Void) {
    self.words = words
    self.isDestructive = isDestructive
    self.action = action
  }
}
