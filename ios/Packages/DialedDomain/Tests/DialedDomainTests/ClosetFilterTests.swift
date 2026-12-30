@testable import DialedDomain
import Testing

private func piece(
  _ id: String = "1", group: String = "tops", isRetired: Bool = false, worksAt: WorksAt? = nil,
  judged: Int = 0, dialed: Int = 0, warm: Int = 0, cold: Int = 0
) -> ClosetPiece {
  ClosetPiece(
    id: id, name: "Rover", brand: nil, category: "top", type: nil, group: group,
    isRetired: isRetired, isGeneric: false, isReading: false, worksAt: worksAt,
    record: judged == 0
      ? nil : ClosetPiece.Record(runs: judged, judged: judged, dialed: dialed, warm: warm, cold: cold, metres: 0),
    photo: nil
  )
}

struct ClosetFilterTests {
  private let web: ClosetFile

  init() throws {
    web = try Golden("closet").file
  }

  @Test func `a piece is known as well as the web says`() {
    for row in web.coverage {
      let coverage = PieceCoverage(judged: row.judged)
      #expect(CopyKey.closet(coverage.label).text == row.out)
    }
    #expect(piece().coverage == .untested)
    #expect(piece(judged: 1).coverage == .partial)
  }

  @Test func `ranges overlap where the web says they do`() {
    for row in web.overlaps {
      guard let asked = WorksAt(lowC: row.fromC, highC: row.toC) else {
        #expect(row.out)
        continue
      }
      let range = WorksAt(lowC: row.lowC, highC: row.highC)
      #expect((range?.overlaps(asked) ?? false) == row.out, "\(row)")
    }
  }

  @Test func `the most dialed are in the web's order`() {
    let pieces = web.mostDialed.sorted { $0.id < $1.id }.map { row in
      piece(row.id, isRetired: row.retired, judged: row.judged, dialed: row.dialed)
    }
    #expect(ClosetOrder.mostDialed(pieces).map(\.id) == web.mostDialed.map(\.id))
  }

  @Test func `the badges are the web's`() {
    for (view, rows) in Dictionary(grouping: web.badges, by: \.view) {
      let badges = PieceBadge.badges(of: rows.map { row in
        piece(
          row.id, isRetired: row.retired, judged: row.judged, dialed: row.dialed, warm: row.warm,
          cold: row.cold
        )
      })
      for row in rows {
        let words = badges[row.id].map { CopyKey.closet($0.label).text }
        #expect(words == row.out, "\(view): \(row.id)")
      }
    }
  }

  @Test func `a piece with no record has no badge`() {
    #expect(PieceBadge.badges(of: [piece()]).isEmpty)
  }

  @Test func `no filter admits all but the retired`() {
    var filter = ClosetFilter()
    #expect(filter.matches(piece()) && !filter.matches(piece(isRetired: true)))
    #expect(filter.count == 0 && filter.worksAt == nil)
    filter.isRetiredShown = true
    #expect(filter.matches(piece(isRetired: true)))
    #expect(filter.count == 0)
  }

  @Test func `each filter leaves out what is not its own`() {
    var filter = ClosetFilter()
    filter.group = "shoes"
    #expect(filter.matches(piece(group: "shoes")) && !filter.matches(piece()))
    #expect(!filter.matches(piece(group: "shoes", isRetired: true)))
    filter.coverage = .covered
    #expect(filter.matches(piece(group: "shoes", judged: 3)))
    #expect(!filter.matches(piece(group: "shoes", judged: 2)))
    #expect(filter.count == 2)
    filter.ask(for: 5 ... 10, of: 0 ... 20, in: .celsius)
    #expect(filter.count == 3)
    #expect(!filter.matches(piece(group: "shoes", judged: 3)), "it has no range")
    let warm = WorksAt(lowC: 10, highC: nil)
    #expect(filter.matches(piece(group: "shoes", worksAt: warm, judged: 3)))
    filter.isRetiredShown = true
    filter.clear()
    #expect(filter.count == 0 && filter.isRetiredShown)
    #expect(filter.matches(piece(isRetired: true)))
  }

  @Test func `an end at the closet's own is open`() {
    var filter = ClosetFilter()
    let span = 30 ... 60
    #expect(filter.degrees(of: span, in: .fahrenheit) == span)
    filter.ask(for: 34 ... 60, of: span, in: .fahrenheit)
    #expect(filter.coldest == Temperature(34, in: .fahrenheit) && filter.warmest == nil)
    #expect(filter.degrees(of: span, in: .fahrenheit) == 34 ... 60)
    filter.ask(for: 30 ... 58, of: span, in: .fahrenheit)
    #expect(filter.coldest == nil && filter.warmest == Temperature(58, in: .fahrenheit))
    #expect(filter.degrees(of: span, in: .fahrenheit) == 30 ... 58)
    filter.ask(for: span, of: span, in: .fahrenheit)
    #expect(filter == ClosetFilter())
  }

  /// The closet can change while a span is asked for.
  @Test func `a span the closet no longer reaches is still a span`() {
    var filter = ClosetFilter()
    filter.ask(for: 34 ... 38, of: 30 ... 60, in: .celsius)
    #expect(filter.degrees(of: 0 ... 10, in: .celsius) == 10 ... 38)
    #expect(filter.degrees(of: 50 ... 60, in: .celsius) == 34 ... 38)
  }

  @Test func `a span is every end there is, in the runner's unit`() {
    let ranges = [WorksAt(lowC: 3, highC: 8), WorksAt(lowC: nil, highC: 14), WorksAt(lowC: -2, highC: nil)]
      .compactMap(\.self)
    #expect(WorksAt.span(of: ranges, in: .celsius) == -2 ... 14)
    #expect(WorksAt.span(of: ranges, in: .fahrenheit) == 28 ... 57)
    #expect(WorksAt.span(of: [], in: .celsius) == nil)
  }

  @Test func `it says how many are on, and what they are`() {
    var filter = ClosetFilter()
    #expect(filter.name == Forms("Filter") && filter.line(in: .celsius) == nil)
    filter.group = "tops"
    #expect(filter.name == Forms(shown: "Filter · 1", said: "Filter, 1"))
    #expect(filter.line(in: .celsius) == nil, "the title says the group")
    filter.coverage = .partial
    #expect(filter.line(in: .celsius) == Forms("Filtered: Partial"))
    filter.ask(for: 5 ... 10, of: 0 ... 20, in: .celsius)
    #expect(filter.line(in: .celsius) == Forms(
      shown: "Filtered: [5–10°] · Partial", said: "Filtered: 5 to 10 degrees, Partial"
    ))
  }

  @Test func `an end is said by itself`() {
    #expect(WorksAt.said(34) == "34 degrees" && WorksAt.said(-1) == "minus 1 degree")
  }

  @Test func `each order has its name`() {
    #expect(ClosetSort.allCases.map { CopyKey.closet($0.label).text } == ["Group", "Most dialed"])
  }
}
