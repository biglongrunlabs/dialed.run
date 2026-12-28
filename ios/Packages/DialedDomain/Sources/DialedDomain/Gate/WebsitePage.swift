public import Foundation

/// A page the app opens in a browser sheet. `WebPage` has those with one
/// address for everybody; a page about one thing, such as a piece, is its own
/// type.
public protocol WebsitePage: Identifiable, Sendable {
  /// `website` is the one the app is set to use.
  func address(on website: URL) -> URL
}

extension WebPage: WebsitePage {}
