import DialedDomain
import Foundation
import Testing

struct ShopSiteTests {
  @Test(arguments: [
    ("https://www.janji.com/rover?size=m", "janji.com"),
    ("HTTPS://Shop.Tracksmith.com./tee", "shop.tracksmith.com"),
    ("https://notdialed.run/tee", "notdialed.run")
  ])
  func `a link is shown by its site, and opens as it is`(link: String, name: String) {
    #expect(ShopSite(link)?.name == name)
    #expect(ShopSite(link)?.link.absoluteString == link)
  }

  @Test(arguments: [
    nil, "", "not a link", "http://janji.com", "javascript:alert(1)", "https://",
    "https://dialed.run/x", "https://www.dialed.run", "https://api.dialed.run/x"
  ])
  func `what the app cannot vouch for is no link`(link: String?) {
    #expect(ShopSite(link) == nil)
  }
}
