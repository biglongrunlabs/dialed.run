import Feed
import Testing

/// The post being read stays where it is when runs go in over it.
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

  /// What is put back when a run goes in over all of these.
  private func held(among posts: [String]) -> PostPlaces.Held? {
    places.held(from: posts, to: ["new"] + posts)
  }

  @Test func `a post that moved before the change was told is put back where it was`() async {
    put("1", top: -300)
    put("2", top: 100)
    await drawn()
    put("1", top: -577)
    put("2", top: -177)
    let held = held(among: ["1", "2"])
    #expect(held?.id == "2")
    #expect(held?.share == 0.25)
  }

  @Test func `once the change is drawn, the new places count`() async {
    put("1", top: 100)
    await drawn()
    put("1", top: 200)
    await drawn()
    #expect(held(among: ["1"])?.share == 0.5)
    places.put("1", at: nil)
    await drawn()
    #expect(held(among: ["1"]) == nil)
  }

  @Test func `the first post with its top in view is held, or else the first in view`() async {
    put("1", top: -400)
    put("2", top: 0)
    put("3", top: 400)
    await drawn()
    #expect(held(among: ["1", "2", "3"])?.id == "2")
    put("1", top: -100, height: 1600)
    await drawn()
    #expect(held(among: ["1"])?.id == "1")
    #expect(held(among: ["1"])?.share == 0.125)
  }

  @Test func `a pixel of it is enough to be in view`() {
    func isInView(top: Double, height: Double) -> Bool {
      PostPlace(top: top, height: height, window: 800).isInView
    }
    #expect(isInView(top: -399, height: 400))
    #expect(!isInView(top: -400, height: 400))
    #expect(isInView(top: 799, height: 400))
    #expect(!isInView(top: 800, height: 400))
    #expect(isInView(top: 0, height: 800))
  }

  @Test func `a post out of view, or as tall as the window, is not held`() async {
    put("above", top: -400)
    put("below", top: 800)
    put("tall", top: 100, height: 800)
    await drawn()
    for id in ["above", "below", "tall", "never drawn"] {
      #expect(held(among: [id]) == nil)
    }
    #expect(held(among: []) == nil)
    put("above", top: -399)
    put("below", top: 799)
    await drawn()
    #expect(held(among: ["above"])?.id == "above")
    #expect(held(among: ["below"])?.id == "below")
  }

  @Test func `a place left over from before the feed was scrolled is not the one read`() async {
    put("7", top: 40, height: 130)
    put("16", top: -100, height: 160)
    put("17", top: 61, height: 137)
    put("18", top: 198, height: 601)
    await drawn()
    #expect(held(among: ["7", "8", "16", "17", "18"])?.id == "17")
    // Its end meets the top of a post that is not the next one.
    put("7", top: 1, height: 60)
    await drawn()
    #expect(held(among: ["7", "8", "17", "18"])?.id == "17")
    // It is the last of the posts, and has the smaller part of the window.
    #expect(held(among: ["17", "18", "19", "7"])?.id == "17")
  }

  @Test func `posts a pixel apart are drawn together, and two points apart are not`() async {
    put("1", top: 0, height: 300)
    put("2", top: 301.5, height: 200)
    put("3", top: 503, height: 297)
    await drawn()
    #expect(held(among: ["1", "2", "3"])?.id == "1")
    put("1", top: 0, height: 299)
    await drawn()
    #expect(held(among: ["1", "2", "3"])?.id == "2")
  }

  @Test func `only what is in view of a post counts`() async {
    put("1", top: -900, height: 1000)
    put("3", top: 150, height: 200)
    put("4", top: 350, height: 100)
    put("6", top: 700, height: 1000)
    await drawn()
    #expect(held(among: ["1", "2", "3", "4", "5", "6"])?.id == "3")
  }

  @Test func `nothing is put back when the posts over it are the same, or it is gone`() async {
    put("2", top: 100)
    await drawn()
    #expect(places.held(from: ["1", "2"], to: ["1", "2", "3"]) == nil)
    #expect(places.held(from: ["1", "2"], to: ["1", "3"]) == nil)
    #expect(places.held(from: ["1", "2"], to: ["2"])?.id == "2")
  }
}

/// A post that was put back is looked at once it is drawn.
@MainActor
struct PutBackTests {
  private let places = PostPlaces()

  private func put(_ top: Double?) {
    places.put("17", at: top.map { PostPlace(top: $0, height: 137, window: 670) })
  }

  /// How many times the feed was scrolled to a post that was 60 points down,
  /// when it lands at each of these places in turn.
  private func scrolls(
    landing tops: [Double?], meanwhile: @escaping @MainActor () -> Void = {}
  ) async throws -> Int {
    put(60)
    await Task {}.value
    let held = try #require(places.held(from: ["17"], to: ["new", "17"]))
    var scrolls = 0
    await places.keep(held, drawn: { meanwhile() }, scroll: {
      put(tops[min(scrolls, tops.count - 1)])
      scrolls += 1
    }).value
    return scrolls
  }

  @Test func `a post that landed in its place is left there`() async throws {
    #expect(try await scrolls(landing: [60]) == 1)
    #expect(try await scrolls(landing: [61.5]) == 1)
    #expect(try await scrolls(landing: [58.5]) == 1)
  }

  @Test func `one that landed elsewhere, or out of sight, is put back again`() async throws {
    #expect(try await scrolls(landing: [62, 60]) == 2)
    #expect(try await scrolls(landing: [nil, 58, 60]) == 3)
  }

  @Test func `one that will not land is left after three more tries`() async throws {
    #expect(try await scrolls(landing: [nil]) == 4)
  }

  @Test func `the feed is left alone once the runner moves it`() async throws {
    #expect(try await scrolls(landing: [nil]) { places.isMoving = true } == 1)
    // Moved and let go before it was looked at.
    #expect(try await scrolls(landing: [nil]) {
      places.isMoving = true
      places.isMoving = false
    } == 1)
    // At rest again, the next one is looked after.
    #expect(try await scrolls(landing: [nil, 60]) == 2)
  }

  @Test func `putting back a newer one ends the one before`() async throws {
    put(60)
    await Task {}.value
    let held = try #require(places.held(from: ["17"], to: ["new", "17"]))
    var first = 0
    let older = places.keep(held, drawn: { await Task.yield() }, scroll: { first += 1 })
    put(nil)
    await places.keep(held, drawn: {}, scroll: { put(60) }).value
    await older.value
    #expect(first == 1)
  }

  @Test func `it waits by itself until a scroll is drawn`() async throws {
    put(60)
    await Task {}.value
    let held = try #require(places.held(from: ["17"], to: ["new", "17"]))
    var scrolls = 0
    await places.keep(held) {
      scrolls += 1
      let isSecond = scrolls == 2
      Task { put(isSecond ? 60 : 300) }
    }.value
    #expect(scrolls == 2)
  }
}
