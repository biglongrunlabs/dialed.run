@testable import DialedDesignCore
import Testing

struct PhotoTurnTests {
  @Test(arguments: [
    // The one shown is still there, wherever it is now.
    ("b", ["a", "b", "c"], ["a", "b", "c"], "b"),
    ("b", ["a", "b", "c"], ["b", "c"], "b"),
    // It went: the one now in its place.
    ("a", ["a", "b", "c"], ["b", "c"], "b"),
    ("b", ["a", "b", "c"], ["a", "c"], "c"),
    // It was the last, so there is none in its place.
    ("c", ["a", "b", "c"], ["a", "b"], "b"),
    ("c", ["a", "b", "c"], ["a"], "a")
  ])
  func `the photo shown stays, or gives its place to the next`(
    shown: String, before: [String], now: [String], next: String
  ) {
    #expect(PhotoTurn.shown(shown, among: before, now: now) == next)
  }

  @Test func `with none left there is none to show`() {
    #expect(PhotoTurn.shown("a", among: ["a"], now: [] as [String]) == nil)
  }

  @Test func `one that was in no place gives way to the first`() {
    #expect(PhotoTurn.shown("z", among: ["a", "b"], now: ["a", "b"]) == "a")
    #expect(PhotoTurn.shown(nil, among: ["a", "b"], now: ["a", "b"]) == "a")
  }
}
