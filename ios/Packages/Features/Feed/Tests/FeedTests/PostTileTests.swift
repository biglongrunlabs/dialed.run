import DialedDomain
import DialedMedia
@testable import Feed
import Foundation
import Testing

struct PostTileTests {
  private func tile(_ post: Post) -> PostTile {
    PostTile(post, in: Units(temperature: .fahrenheit, distance: .miles), at: runStart + 7200)
  }

  private func weather(isProviders: Bool) -> Post.Conditions {
    let range = TemperatureRange(low: Temperature(celsius: 5), high: Temperature(celsius: 5))
    return .init(range: range, sky: "Light rain", isProviders: isProviders)
  }

  @Test func `a post with nothing more is who, when and how far`() {
    let tile = tile(post())
    #expect(tile.id == "1")
    #expect(tile.name == "@dana_k")
    #expect(tile.initial == "D")
    #expect(tile.posted == Forms(shown: "2h ago", said: "2 hours ago"))
    #expect(tile.distance == Forms(shown: "8.1 mi", said: "8.1 miles"))
    #expect(tile.device == nil)
    #expect(tile.tag == nil)
    #expect(tile.verdict == nil)
    #expect(tile.photo == nil)
    #expect(tile.place == nil)
    #expect(tile.conditions == nil)
    #expect(tile.indoor == nil)
    #expect(!tile.isCredited)
    #expect(tile.said == "@dana_k, 2 hours ago, 8.1 miles")
  }

  @Test func `a runner with no username is a runner`() {
    let tile = tile(post(handle: nil))
    #expect(tile.name == "A runner")
    #expect(tile.initial == "A")
  }

  @Test func `a post with everything says it in the order it is drawn`() {
    let tile = tile(post(
      isOwn: true, isIndoor: true, device: "Garmin Forerunner", conditions: weather(isProviders: true),
      verdict: .bitWarm, photos: ["p1", "p2"], isUnderReview: true
    ))
    #expect(tile.posted.shown == "2h ago\u{A0}· You")
    #expect(tile.device == "Garmin Forerunner")
    #expect(tile.tag?.shown == "Under review")
    #expect(tile.verdict == .bitWarm)
    #expect(tile.photo == .kit(id: "1", photo: "p1"))
    #expect(tile.conditions?.shown == "41° · Light rain")
    #expect(tile.indoor == nil)
    #expect(tile.isCredited)
    #expect(
      tile.said == """
      @dana_k, 2 hours ago, You, Garmin Forerunner, Under review, other runners can't see this, \
      Verdict: A bit warm, Photo 1 of 2, 8.1 miles, 41 degrees, Light rain
      """
    )
  }

  @Test func `weather the runner set is not credited`() {
    #expect(!tile(post(conditions: weather(isProviders: false))).isCredited)
  }

  @Test func `a run indoors with no weather says indoor`() {
    let tile = tile(post(isIndoor: true, photos: ["p1"]))
    #expect(tile.indoor == .feed(.indoor))
    #expect(tile.said == "@dana_k, 2 hours ago, 8.1 miles, Indoor")
  }
}
