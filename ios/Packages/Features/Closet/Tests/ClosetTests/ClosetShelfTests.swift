@testable import Closet
import DialedDomain
import Testing

private func piece(
  _ id: String, group: String = "tops", isRetired: Bool = false, isGeneric: Bool = false,
  worksAt: WorksAt? = nil, judged: Int = 0
) -> ClosetPiece {
  ClosetPiece(
    id: id, name: "Rover", brand: nil, category: "top", type: nil, group: group,
    isRetired: isRetired, isGeneric: isGeneric, isReading: false, worksAt: worksAt,
    record: .init(runs: judged, judged: judged, dialed: judged, warm: 0, cold: 0, metres: 0), photo: nil
  )
}

struct ClosetShelfTests {
  private let pieces = [
    piece("shoe", group: "shoes", worksAt: WorksAt(lowC: 0, highC: 10), judged: 5),
    piece("tee", isGeneric: true),
    piece("cape", group: "capes", judged: 1),
    piece("old", isRetired: true, worksAt: WorksAt(lowC: -10, highC: 30), judged: 6)
  ]

  private func shelf(
    _ sort: ClosetSort = .group, _ narrow: (inout ClosetFilter) -> Void = { _ in }
  ) -> ClosetShelf {
    var filter = ClosetFilter()
    narrow(&filter)
    return ClosetShelf(pieces, filter, sort, in: Units(temperature: .celsius, distance: .miles))
  }

  @Test func `it is every worn piece, in the order asked for`() {
    #expect(shelf().tiles.map(\.id) == ["tee", "shoe", "cape"])
    #expect(shelf(.mostDialed).tiles.map(\.id) == ["shoe", "cape", "tee"])
    #expect(shelf().title == Forms("3 pieces"))
    #expect(shelf().filtered == nil && !shelf().isNoMatch)
  }

  @Test func `retired pieces are last, tagged, and counted once shown`() {
    let all = shelf { $0.isRetiredShown = true }
    #expect(all.tiles.map(\.id) == ["tee", "shoe", "cape", "old"])
    #expect(all.tiles.last?.tags == [Forms("Retired")])
    #expect(all.groups.map(\.count) == [4, 2, 1])
    #expect(all.span == -10 ... 30)
    #expect(shelf().retired == Forms(shown: "Retired (1)", said: "Show retired (1)"))
    let none = ClosetShelf([], ClosetFilter(), .group, in: Units(temperature: .celsius, distance: .miles))
    #expect(none.retired == nil && !none.isNoMatch)
  }

  @Test func `a filter's counts are the closet's, whatever else is on`() {
    let tops = shelf { $0.group = "tops"; $0.coverage = .untested }
    #expect(tops.groups.map(\.words.text) == ["All", "Tops", "Shoes"])
    #expect(tops.groups.map(\.value) == [nil, "tops", "shoes"])
    #expect(tops.groups.map(\.count) == [3, 1, 1])
    #expect(tops.coverages.map(\.words.text) == ["All", "Covered", "Partial", "Untested"])
    #expect(tops.coverages.map(\.value) == [nil, .covered, .partial, .untested])
    #expect(tops.coverages.map(\.count) == [3, 1, 1, 1])
    #expect(tops.title == Forms(shown: "1 · Tops", said: "1, Tops"))
    #expect(tops.filtered == Forms("Filtered: Untested"))
  }

  @Test func `works at is asked for in the span of the closet`() {
    #expect(shelf().span == 0 ... 10 && shelf().degrees == 0 ... 10)
    #expect(shelf().worksAt == nil)
    let warm = shelf { $0.ask(for: 4 ... 10, of: 0 ... 10, in: .celsius) }
    #expect(warm.degrees == 4 ... 10)
    #expect(warm.worksAt?.shown == "4°+")
    #expect(warm.tiles.map(\.id) == ["shoe"])
  }

  @Test func `filters that leave nothing say so`() {
    let none = shelf { $0.group = "shoes"; $0.coverage = .partial }
    #expect(none.isNoMatch && none.tiles.isEmpty)
    #expect(none.stillGeneric == nil)
  }

  @Test func `the most dialed is of what is in view`() {
    let both = [piece("a", judged: 9), piece("b", group: "shoes", judged: 5), piece("c", judged: 1)]
    let units = Units(temperature: .celsius, distance: .miles)
    let all = ClosetShelf(both, ClosetFilter(), .group, in: units)
    #expect(all.tiles.allSatisfy { $0.badge == nil }, "two of them are always dialed")
    var tops = ClosetFilter()
    tops.group = "tops"
    #expect(ClosetShelf(both, tops, .group, in: units).tiles.map(\.badge) == [.mostDialed, nil])
  }

  @Test func `a press and hold offers what the piece's page does`() {
    let tiles = shelf { $0.isRetiredShown = true }.tiles
    #expect(tiles.first?.actions.map(\.words.text) == ["Edit", "Retire", "Delete"])
    #expect(tiles.last?.actions.map(\.words.text) == ["Unretire", "Delete"])
    #expect(tiles.first?.actions.map(\.isDestructive) == [false, false, true])
    #expect(tiles.last?.actions.map(\.isDestructive) == [false, true])
  }

  @Test func `starters are counted among what is in view`() {
    #expect(
      shelf().stillGeneric == "1 of 3 pieces are still generic. Name the ones you reach for."
    )
    #expect(shelf { $0.group = "shoes" }.stillGeneric == nil)
  }
}
