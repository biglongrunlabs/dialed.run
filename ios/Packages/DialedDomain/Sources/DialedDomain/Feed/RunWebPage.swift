public import Foundation

/// A page about one shared run.
public enum RunWebPage: WebsitePage, Hashable {
  /// Its own page, where its runner changes or deletes it.
  case run(id: String)
  /// The same page, with the report open over it.
  case report(id: String)
  case verdict(id: String)
  /// Where a piece that was worn is sold.
  case shop(URL)

  public var id: Self {
    self
  }

  public func address(on website: URL) -> URL {
    switch self {
    case let .run(id): website.appending(path: "/feed/entry/\(id)")
    case let .report(id):
      website.appending(path: "/feed/entry/\(id)")
        .appending(queryItems: [URLQueryItem(name: "report", value: "true")])
    case let .verdict(id): website.appending(path: "/feed/verdict/\(id)")
    case let .shop(link): link
    }
  }
}
