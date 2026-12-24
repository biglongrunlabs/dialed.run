public import DialedDomain

/// Something the website does, offered in a menu.
public struct WebAction {
  let words: CopyKey
  let action: () -> Void

  public init(_ words: CopyKey, action: @escaping () -> Void) {
    self.words = words
    self.action = action
  }
}
