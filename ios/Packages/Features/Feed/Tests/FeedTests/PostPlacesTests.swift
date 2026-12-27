import Feed
import Testing

/// The post being read stays where it is when something comes or goes over it.
@MainActor
struct PostPlacesTests {
  private let places = PostPlaces()

  /// What was put in before this has been drawn.
  private func drawn() async {
    await Task {}.value
  }

  private func put(_ id: String, top: Double, height: Double = 400) {
    places.put(id, at: PostPlace(top: top, height: height, window: 800))
  }

  @Test func `a post that moved before the change was told is put back where it was`() async {
    put("1", top: -300)
    put("2", top: 100)
    await drawn()
    put("1", top: -577)
    put("2", top: -177)
    #expect(places.held(among: ["1", "2"]) == .init(id: "2", share: 0.25))
    #expect(places.held(from: ["1", "2"], to: ["0", "1", "2"]) == .init(id: "2", share: 0.25))
  }

  @Test func `once the change is drawn, the new places count`() async {
    put("1", top: 100)
    await drawn()
    put("1", top: 200)
    await drawn()
    #expect(places.held(among: ["1"]) == .init(id: "1", share: 0.5))
    places.put("1", at: nil)
    await drawn()
    #expect(places.held(among: ["1"]) == nil)
  }

  @Test func `the first post with its top in view is held, or else the first in view`() async {
    put("1", top: -100)
    put("2", top: 0)
    put("3", top: 400)
    await drawn()
    #expect(places.held(among: ["1", "2", "3"])?.id == "2")
    #expect(places.held(among: ["1"]) == .init(id: "1", share: -0.25))
  }

  @Test func `a post out of view, or as tall as the window, is not held`() async {
    put("above", top: -400)
    put("below", top: 800)
    put("tall", top: 100, height: 800)
    await drawn()
    #expect(places.held(among: ["above", "below", "tall", "never drawn"]) == nil)
    put("above", top: -399)
    put("below", top: 799)
    await drawn()
    #expect(places.held(among: ["above"])?.id == "above")
    #expect(places.held(among: ["below"])?.id == "below")
  }

  @Test func `nothing is put back when the posts over it are the same, or it is gone`() async {
    put("2", top: 100)
    await drawn()
    #expect(places.held(from: ["1", "2"], to: ["1", "2", "3"]) == nil)
    #expect(places.held(from: ["1", "2"], to: ["1", "3"]) == nil)
    #expect(places.held(from: ["1", "2"], to: ["2"])?.id == "2")
  }
}
