import DialedDomain
import Foundation
import Testing

struct WebsitePageTests {
  @Test(arguments: [
    (RunWebPage.run(id: "K1"), "https://web.test/feed/entry/K1"),
    (.report(id: "K1"), "https://web.test/feed/entry/K1?report=true"),
    (.verdict(id: "K1"), "https://web.test/feed/verdict/K1")
  ])
  func `a page about a run names it in its address`(page: RunWebPage, address: String) throws {
    let website = try #require(URL(string: "https://web.test"))
    #expect(page.address(on: website).absoluteString == address)
    #expect(page.id == page)
  }

  @Test func `a shop's page is the shop's own`() throws {
    let website = try #require(URL(string: "https://web.test"))
    let shop = try #require(URL(string: "https://shop.test/tee?size=m"))
    #expect(RunWebPage.shop(shop).address(on: website) == shop)
  }

  @Test func `a page everybody has is on the app's website`() throws {
    let website = try #require(URL(string: "https://web.test"))
    #expect(WebPage.findARunner.address(on: website).absoluteString == "https://web.test/feed/search")
  }
}
