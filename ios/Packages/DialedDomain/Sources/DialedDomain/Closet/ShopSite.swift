public import Foundation

/// The site a product link goes to, as it is shown beside the link: "janji.com"
/// for a page of `https://www.janji.com`. A runner reads it to see where the
/// link leads before following it.
public struct ShopSite: Equatable, Sendable {
  private static let own = "dialed.run"

  public let link: URL
  public let name: String

  /// Nothing for what is not an https address, or is one of the app's own,
  /// which the name beside it would vouch for.
  public init?(_ link: String?) {
    guard
      let address = link.flatMap(URL.init(string:)), address.scheme?.lowercased() == "https",
      let host = address.host()?.lowercased()
    else { return nil }
    let bare = host.hasSuffix(".") ? String(host.dropLast()) : host
    let name = bare.hasPrefix("www.") ? String(bare.dropFirst(4)) : bare
    if name == Self.own || name.hasSuffix(".\(Self.own)") {
      return nil
    }
    self.link = address
    self.name = name
  }
}
