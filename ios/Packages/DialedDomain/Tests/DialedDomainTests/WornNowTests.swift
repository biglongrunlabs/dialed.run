import DialedDomain
import Testing

struct WornNowTests {
  private let web: ConditionsFile

  init() throws {
    web = try Golden("conditions").file
  }

  private func worn(
    _ feels: Double, _ low: Double, _ high: Double, _ precipitation: Precipitation?, days: Int = 14
  ) -> WornNow {
    WornNow(
      feels: Temperature(celsius: feels),
      range: TemperatureRange(low: Temperature(celsius: low), high: Temperature(celsius: high)),
      precipitation: precipitation, days: days, matched: nil
    )
  }

  @Test func `the weather is named as the web names it`() {
    #expect(!web.words.isEmpty)
    for row in web.words {
      let now = worn(row.feelsC, row.minC, row.maxC, Precipitation(rawValue: row.precip))
      #expect(now.matched(in: row.unit).shown == row.matched)
      #expect(now.feels(in: row.unit).shown == row.feels)
      #expect(now.same(in: row.unit, inWindow: false).said == row.sameSaid)
      #expect(now.same(in: row.unit, inWindow: true).said == row.sameInWindowSaid)
    }
  }

  @Test func `its degrees are said as words, and its range is drawn in brackets`() {
    let now = worn(6.5, 5, 8.5, .damp, days: 3)
    #expect(now.matched(in: .fahrenheit) == Forms(shown: "44° and damp", said: "44 degrees and damp"))
    #expect(
      now.feels(in: .fahrenheit) == Forms(shown: "feels 44° damp", said: "feels like 44 degrees damp")
    )
    #expect(
      now.same(in: .fahrenheit, inWindow: true).shown
        == "Same conditions · Feels [41–47°] · damp · 3\u{A0}days"
    )
    #expect(
      now.same(in: .fahrenheit, inWindow: false).shown == "Same conditions · Feels [41–47°] · damp"
    )
  }

  @Test func `a kind of wet this build does not know is left out`() {
    let now = worn(6.5, 5, 8.5, nil)
    #expect(now.matched(in: .celsius).shown == "7°")
    #expect(now.feels(in: .celsius).shown == "feels 7°")
    #expect(now.same(in: .celsius, inWindow: false).shown == "Same conditions · Feels [5–9°]")
  }

  @Test func `two weeks is wider than three days`() {
    #expect(worn(1, 1, 1, .dry, days: 14).isWidened)
    #expect(!worn(1, 1, 1, .dry, days: 3).isWidened)
  }

  @Test func `a match keeps its count, its groups and its sentence`() {
    let tops = WornGroup(name: .closetGroup(.tops), runners: 5, share: .most)
    #expect(tops.name.text == "Tops")
    #expect(tops.runners == 5)
    #expect(tops.share == .most)
    let matched = WornNow.Matched(runners: 6, groups: [tops], summary: "Most got it right in tee.")
    #expect(matched.runners == 6)
    #expect(matched.groups == [tops])
    #expect(matched.summary == "Most got it right in tee.")
  }

  @Test func `the shares and the groups have the web's words`() {
    let shares = Dictionary(uniqueKeysWithValues: web.shareWords.map { ($0.share, $0.out) })
    #expect(
      shares == Dictionary(
        uniqueKeysWithValues: WornGroup.Share.allCases.map { ($0.rawValue, $0.words.text) }
      )
    )
    #expect(web.groupLabels.count == ClosetGroupCopy.allCases.count)
    for row in web.groupLabels {
      #expect(CopyKey.closetGroup(row.group)?.text == row.out)
    }
    #expect(CopyKey.closetGroup("capes") == nil)
  }

  @Test func `a place has the web's short name`() {
    #expect(web.placeNames.count > 200)
    for row in web.placeNames {
      #expect(PlaceName.short(row.address) == row.out, "\(row.address)")
    }
  }

  /// The one rule that keeps where a runner is from leaving the phone (#1975).
  @Test(arguments: [
    (44.977_753, -93.265_011, 44.98, -93.27), (-33.868_82, 151.209_295, -33.87, 151.21),
    (0.004, -0.004, 0, 0), (90, 180, 90, 180)
  ])
  func `a spot is never finer than two decimals`(
    latitude: Double, longitude: Double, kept: Double, keptLongitude: Double
  ) {
    let spot = Spot(latitude: latitude, longitude: longitude)
    #expect(spot.latitude == kept)
    #expect(spot.longitude == keptLongitude)
    #expect(FeedPlace(spot: spot, city: "Oslo").spot == spot)
    #expect(FeedPlace(spot: spot, city: "Oslo").city == "Oslo")
  }

  @Test func `blanks are filled in as drawn and as said`() {
    let words = ConditionsCopy.lineInThreeDays.filled([
      "count": Forms("6"), "conditions": Forms(shown: "feels 36°", said: "feels like 36 degrees")
    ])
    #expect(words.shown == "6 runners logged feels 36° in the last 3 days.")
    #expect(words.said == "6 runners logged feels like 36 degrees in the last 3 days.")
  }
}
