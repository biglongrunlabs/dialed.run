public import Foundation

/// A page the app opens in a browser sheet. `WebPage` has those with one
/// address for everybody; a page about one thing, such as a piece, is its own
/// type.
public protocol WebsitePage: Identifiable, Sendable {
  /// `website` is the one the app is set to use.
  func address(on website: URL) -> URL
}

extension WebPage: WebsitePage {}

extension URL {
  /// A page of this website, reached through its log-in, which sends on whoever
  /// is signed in.
  func throughLogIn(to path: String) -> URL {
    appending(path: "/auth/login")
      .appending(queryItems: [URLQueryItem(name: "redirect", value: path)])
  }
}

/// A page about one piece of the closet.
public enum PieceWebPage: WebsitePage, Hashable {
  /// Its own page, which retires, deletes and corrects it.
  case piece(id: String)
  case edit(id: String)
  /// The shop's own page, at the link the piece holds.
  case shop(URL)

  public var id: Self {
    self
  }

  public func address(on website: URL) -> URL {
    switch self {
    case let .piece(id): website.appending(path: "/closet/\(id)")
    // It can fail for a visitor who is not logged in (#2267).
    case let .edit(id): website.throughLogIn(to: "/closet/edit/\(id)")
    case let .shop(link): link
    }
  }
}
