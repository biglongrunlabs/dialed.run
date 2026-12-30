@testable import Closet
import DialedDomain
import DialedMedia
import Testing

private func piece(
  _ id: String, type: String? = nil, group: String = "tops", brand: String? = nil,
  isRetired: Bool = false, worksAt: WorksAt? = nil, record: ClosetPiece.Record? = nil,
  photo: ClosetPiece.Photo? = nil
) -> ClosetPiece {
  ClosetPiece(
    id: id, name: "Rover \(id)", brand: brand, category: "top", type: type, group: group,
    isRetired: isRetired, isGeneric: false, isReading: false, worksAt: worksAt, record: record,
    photo: photo
  )
}

private func ran(_ runs: Int, judged: Int = 0, dialed: Int = 0) -> ClosetPiece.Record {
  .init(runs: runs, judged: judged, dialed: dialed, warm: 0, cold: 0, metres: 0)
}

private func there(
  _ pieces: [ClosetPiece], _ change: (inout GarmentDraft) -> Void = { _ in }
) -> AlreadyThere {
  var draft = GarmentDraft()
  change(&draft)
  return AlreadyThere(pieces, like: draft, in: Units(temperature: .fahrenheit, distance: .miles))
}

struct AlreadyThereTests {
  @Test func `only its own group is listed, under the group's name`() {
    let pieces = [piece("a"), piece("b", group: "outer")]
    #expect(there(pieces).title == Forms(
      shown: "Already in your closet · Tops", said: "Already in your closet, Tops"
    ))
    #expect(there(pieces).rows.map(\.id) == ["a"])
    #expect(there(pieces).empty == nil)
    let outer = there(pieces) { $0.layer = .outer }
    #expect(outer.title.shown == "Already in your closet · Outer")
    #expect(outer.rows.map(\.id) == ["b"])
  }

  @Test func `a layer left from another category does not count`() {
    let pieces = [piece("cap", group: "hands_head"), piece("shell", group: "outer")]
    let there = there(pieces) {
      $0.layer = .outer
      $0.category = .headwear
      $0.name = "Rover cap"
    }
    #expect(there.title.shown == "Already in your closet · Hands / head")
    #expect(there.rows.map(\.id) == ["cap"])
    #expect(there.rows.first?.flags == [Forms("Same name")])
  }

  @Test func `the picked type is first, then in use, most worn and newest`() {
    let pieces = [
      piece("old"), piece("new"), piece("worn", record: ran(3)),
      piece("retired", isRetired: true, record: ran(9)),
      piece("tee", type: "tee", isRetired: true)
    ]
    #expect(there(pieces).rows.map(\.id) == ["worn", "new", "old", "retired", "tee"])
    #expect(there(pieces) { $0.type = "tee" }.rows.map(\.id) == [
      "tee", "worn", "new", "old", "retired"
    ])
  }

  @Test func `five are listed at most`() {
    #expect(there(["1", "2", "3", "4", "5", "6"].map { piece($0) }).rows.count == 5)
  }

  @Test func `with none it says so, by its type once one is picked`() {
    #expect(there([]).empty == Forms("No tops yet."))
    #expect(there([]) { $0.type = "longSleeve" }.empty == Forms(
      shown: "No L/S crews yet.", said: "No long-sleeve crews yet."
    ))
  }

  @Test func `a row says how it has done`() {
    let row = there([piece(
      "a", brand: "Janji", worksAt: WorksAt(lowC: 3.3, highC: 7.8),
      record: ran(9, judged: 8, dialed: 7), photo: .init(version: "v1", isChecking: false)
    )]).rows.first
    #expect(row?.name == "Janji Rover a")
    #expect(row?.photo == .piece(id: "a", size: .thumb, version: "v1"))
    #expect(row?.record == Forms(
      shown: "9 runs · 7/8 dialed 38–46°",
      said: "9 runs, 7 of 8 runs dialed 38 to 46 degrees"
    ))
    #expect(row?.flags == [])
  }

  @Test func `a row with no range or no verdict says less`() {
    let judged = there([piece("a", record: ran(1, judged: 1, dialed: 1))]).rows.first
    #expect(judged?.record.shown == "1 run · 1/1 dialed")
    let unjudged = there([piece("a", worksAt: WorksAt(lowC: 3, highC: 8), record: ran(2))]).rows.first
    #expect(unjudged?.record.shown == "2 runs · No verdict yet")
    #expect(there([piece("a")]).rows.first?.record.shown == "0 runs · No verdict yet")
  }

  @Test func `the same name is flagged whatever its case and marks`() {
    let pieces = [piece("Á", brand: "Janji", isRetired: true)]
    func flags(_ brand: String, _ name: String) -> [String]? {
      there(pieces) {
        $0.brand = brand
        $0.name = name
      }.rows.first?.flags.map(\.shown)
    }
    #expect(flags("JANJI", "rover-a") == ["Same name", "Retired"])
    #expect(flags("", "rover a") == ["Retired"])
    #expect(flags("Janji", "rover") == ["Retired"])
  }

  @Test func `no name yet is nobody's name`() {
    let nameless = ClosetPiece(
      id: "a", name: "™", brand: nil, category: "top", type: nil, group: "tops",
      isRetired: false, isGeneric: false, isReading: false, worksAt: nil, record: nil, photo: nil
    )
    #expect(there([nameless]).rows.first?.flags == [])
  }
}
