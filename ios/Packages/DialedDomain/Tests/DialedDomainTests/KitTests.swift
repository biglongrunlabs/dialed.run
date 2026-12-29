import DialedDomain
import Foundation
import Testing

struct KitTests {
  private let golden: KitFile

  init() throws {
    golden = try Golden<KitFile>("kit").file
  }

  @Test func `the sky is the website's word for what fell`() {
    #expect(golden.sky.map { Sky(precipitation: $0.precipMm).rawValue } == golden.sky.map(\.out))
  }

  @Test func `a run's reading is the website's`() {
    for row in golden.reading {
      let forms = run(temperature: row.tempC).reading(in: row.unit)
      #expect(forms == Forms(shown: row.shown, said: midSentence(row.said)))
    }
  }

  @Test func `what the closet is matched against is the website's`() {
    for row in golden.matched {
      let forms = run(feelsLike: row.feelsLikeC).matched(in: row.unit)
      #expect(forms == Forms(shown: row.shown, said: midSentence(row.said)))
    }
  }

  @Test func `a run is counted at the end its verdict names`() throws {
    let run = run(feelsLike: 2)
    #expect(run.band.floorC == 0)
    for row in golden.judgedBand {
      let verdict = try #require(Verdict(rawValue: row.verdict))
      #expect(run.band(judged: verdict).floorC == row.out)
    }
  }

  @Test func `the tags are the website's, in its order`() {
    #expect(EntryTag.allCases.map(\.rawValue) == golden.tags.map(\.tag))
  }

  @Test func `the answers offered are the website's`() throws {
    for row in golden.chips {
      let pieces = row.kit.map {
        KitPiece(id: $0.itemId, name: $0.name, category: $0.category, layer: $0.layer)
      }
      let record = try BandRecord(
        pieces: row.records.mapValues {
          .init(runs: $0.total, dialed: $0.dialed, colder: $0.colder, warmer: $0.warmer)
        },
        tags: Dictionary(uniqueKeysWithValues: row.tagUse.map { name, uses in
          try (#require(EntryTag(rawValue: name)), uses)
        })
      )
      let answer = KitAnswer(
        verdict: row.verdict.flatMap(Verdict.init(rawValue:)),
        tags: Set(row.chosenTags.compactMap(EntryTag.init(rawValue:))),
        flags: row.chosenFlags.compactMapValues(PieceFlag.init(rawValue:)), audience: .private
      )
      let chips = Chips.suggested(for: answer, on: pieces, given: record)
      #expect(
        chips.map { drawn($0, on: pieces) }
          == row.out.map { [$0.pieceId, $0.flag, $0.tag, $0.words] }
      )
    }
  }

  @Test(arguments: [
    ("top", nil), ("bottom", nil), ("headwear", nil), ("neckwear", nil), ("gloves", nil),
    ("top", "outer"), ("accessory", "outer")
  ] as [(String, String?)])
  func `a piece that sets warmth`(category: String, layer: String?) {
    #expect(KitPiece(id: "P", name: "Piece", category: category, layer: layer).setsWarmth)
  }

  @Test(arguments: [
    ("socks", nil), ("shoes", nil), ("accessory", nil), ("cape", "mid")
  ] as [(String, String?)])
  func `a piece that does not set warmth`(category: String, layer: String?) {
    #expect(!KitPiece(id: "P", name: "Piece", category: category, layer: layer).setsWarmth)
  }

  @Test func `a kit's headline is how far, and how warm where that is known`() {
    func kit(_ conditions: RunConditions?) -> Kit {
      Kit(
        id: "K", day: RunDay(startedAt: .distantPast, observedZone: nil, runnerZone: nil),
        distance: .init(metres: 9978), conditions: conditions, pieces: [],
        answer: KitAnswer(audience: .private), watchRating: nil, revision: 0
      )
    }
    let units = Units(temperature: .fahrenheit, distance: .miles)
    #expect(
      kit(run(temperature: 5)).headline(in: units)
        == Forms(shown: "6.2 at 41°", said: "6.2 miles at 41 degrees")
    )
    #expect(kit(nil).headline(in: units) == Forms(shown: "6.2 mi", said: "6.2 miles"))
  }

  @Test func `a dialed run offers the way its weakest piece is usually off`() {
    let glove = KitPiece(id: "P", name: "Power", category: "gloves", layer: nil)
    let record = BandRecord(
      pieces: ["P": .init(runs: 4, dialed: 1, colder: 3, warmer: 0)], tags: [:]
    )
    let answer = KitAnswer(verdict: .dialed, audience: .private)
    let chips = Chips.suggested(for: answer, on: [glove], given: record)
    #expect(chips.first == .flag(pieceID: "P", .notEnough))
  }

  @Test func `a band's history is counted by side`() {
    let band = Forms(shown: "38–46°", said: "38 to 46 degrees")
    let some = BandHistory(band: band, counts: [.wayCold: 1, .bitCold: 1, .dialed: 5, .bitWarm: 1])
    #expect(some.none == nil)
    #expect(
      some.counts == Forms(
        shown: "[38–46°] · 2 cold · 5 dialed · 1 warm",
        said: "38 to 46 degrees, 2 cold, 5 dialed, 1 warm"
      )
    )
    #expect(
      BandHistory(band: band, counts: [:]).none == Forms(
        shown: "No runs in this band yet.", said: "No runs in 38 to 46 degrees yet."
      )
    )
  }

  @Test func `the Noted line says how often a piece is worn in the band`() {
    let band = Forms(shown: "38–46°", said: "38 to 46 degrees")
    #expect(
      BandWear(worn: 8, total: 9).noted("Rover", in: band) == Forms(
        shown: "Rover is now 8 of 9 in 38–46°.",
        said: "Rover is now on 8 of 9 runs in 38 to 46 degrees."
      )
    )
  }

  @Test func `a piece is labelled with its brand when it has one`() {
    func label(_ brand: String?) -> String {
      KitOption(
        id: "P", name: "Rover", brand: brand, kind: "Top", isMatch: true,
        photo: .init(version: "1")
      ).label
    }
    #expect(label("Janji") == "Janji Rover")
    #expect(label(nil) == "Rover")
  }

  @Test func `what a kit screen is given is kept as given`() {
    let conditions = run()
    let group = KitGroup(name: "tops", pieces: [])
    let options = KitOptions(
      distance: Distance(metres: 5000), conditions: conditions, isWeatherPending: true,
      kitID: "K", audience: .world, groups: [group]
    )
    #expect(options.distance == Distance(metres: 5000))
    #expect(options.conditions == conditions)
    #expect(options.isWeatherPending)
    #expect(options.kitID == "K")
    #expect(options.audience == .world)
    #expect(options.groups == [group])

    let day = RunDay(startedAt: .distantPast, observedZone: nil, runnerZone: nil)
    let suggested = SuggestedKit(pieceIDs: ["P"], day: day, conditions: conditions)
    #expect(suggested.pieceIDs == ["P"])
    #expect(suggested.day == day)
    #expect(suggested.conditions == conditions)

    let kit = KitToSend(pieceIDs: ["P"], audience: .runners)
    #expect(kit.pieceIDs == ["P"])
    #expect(kit.audience == .runners)

    let sent = VerdictToSend(
      verdict: .dialed, audience: .world, tags: [.chafed],
      flags: [.init(pieceID: "P", flag: .tooMuch)], effort: .easy, revision: 3
    )
    #expect(sent.flags.first?.pieceID == "P")
    #expect(sent.flags.first?.flag == .tooMuch)
    #expect(sent.revision == 3)
  }

  @Test(arguments: [
    (nil, "Fine"), (PieceFlag.tooMuch, "Too much"), (.notEnough, "Not enough")
  ] as [(PieceFlag?, String)])
  func `how a piece did`(flag: PieceFlag?, words: String) {
    #expect(CopyKey.flag(flag).text == words)
  }

  @Test func `a sentence about who sees a run names them`() {
    #expect(WritableAudience.allCases.map(CopyKey.log(.changedAudience).naming) == [
      "This changed since you loaded it. It's now Private.",
      "This changed since you loaded it. It's now Shared.",
      "This changed since you loaded it. It's now Public."
    ])
  }

  @Test func `efforts, audiences and groups have the website's words`() {
    #expect(Effort.allCases.map { CopyKey.effort($0).text } == ["Easy", "Steady", "Workout", "Race"])
    #expect(WritableAudience.allCases.map { CopyKey.audience($0).text } == ["Private", "Shared", "Public"])
    #expect(WritableAudience.allCases.map { CopyKey.audienceWhy($0).text } == [
      "Only you.", "Runners signed in to dialed.run.",
      "Anyone with the link, no sign-in. Never when or where you ran."
    ])
    #expect(CopyKey.group("hands_head")?.text == "Hands / head")
    #expect(CopyKey.group("capes") == nil)
  }

  /// The website writes a line of measures as a sentence, and these are parts
  /// of one.
  private func midSentence(_ said: String) -> String {
    said.prefix(1).lowercased() + said.dropFirst()
  }

  private func run(temperature: Double = 0, feelsLike: Double = 0) -> RunConditions {
    RunConditions(
      temperature: .init(celsius: temperature), feelsLike: .init(celsius: feelsLike), sky: .damp,
      coldest: .init(celsius: -3), warmest: .init(celsius: 5), isProviders: true
    )
  }

  private func drawn(_ chip: Chip, on pieces: [KitPiece]) -> [String?] {
    let words = chip.words(on: pieces)
    return switch chip {
    case let .flag(id, flag): [id, flag.rawValue, nil, words]
    case let .tag(tag): [nil, nil, tag.rawValue, words]
    }
  }
}
