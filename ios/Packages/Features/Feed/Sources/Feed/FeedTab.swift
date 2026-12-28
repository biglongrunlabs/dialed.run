public import DialedDomain

/// The feed's two views, in their order.
public enum FeedTab: CaseIterable, Sendable {
  case following
  case conditions

  public var name: CopyKey {
    switch self {
    case .following: .conditions(.following)
    case .conditions: .conditions(.yours)
    }
  }
}
