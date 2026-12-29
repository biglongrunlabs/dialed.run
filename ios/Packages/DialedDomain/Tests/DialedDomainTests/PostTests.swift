import DialedDomain
import Foundation
import Testing

struct PostTests {
  private let web: FeedFile

  init() throws {
    web = try Golden("feed").file
  }

  @Test func `when a run was is the web's, at every age`() {
    #expect(!web.postedLabel.isEmpty)
    for row in web.postedLabel {
      let day = RunDay(
        startedAt: Date(timeIntervalSince1970: row.epochSeconds), observedZone: row.timeZone,
        runnerZone: nil
      )
      let posted = day.posted(at: Date(timeIntervalSince1970: row.nowEpochSeconds))
      #expect(posted == Forms(shown: row.shown, said: row.said))
    }
  }

  @Test func `a range is the web's`() {
    #expect(!web.rangeForms.isEmpty)
    for row in web.rangeForms {
      #expect(range(row.minC, row.maxC).forms(in: row.unit) == Forms(shown: row.shown, said: row.said))
    }
  }

  @Test func `each kind of wet has the web's word`() {
    let words = Dictionary(uniqueKeysWithValues: web.precipWords.map { ($0.precip, $0.out) })
    let ours = Dictionary(uniqueKeysWithValues: Precipitation.allCases.map { ($0.rawValue, $0.word) })
    #expect(ours == words)
  }

  @Test func `the weather is its temperature and its sky`() {
    let conditions = Post.Conditions(range: range(3.3, 7.8), sky: "Light rain", isProviders: true)
    #expect(
      conditions.forms(in: .fahrenheit)
        == Forms(shown: "38–46° · Light rain", said: "38 to 46 degrees, Light rain")
    )
  }

  @Test func `a verdict is said as one`() {
    #expect(CopyKey.said(.bitWarm) == "Verdict: A bit warm")
  }

  @Test func `a run ready to log is named by its distance, else its time`() {
    let duration = RunDuration(seconds: 2892)
    #expect(
      CopyKey.readyToLog(Distance(metres: 10000), duration, in: .miles)
        == Forms(shown: "6.2 mi today is ready to log", said: "6.2 miles today is ready to log")
    )
    #expect(
      CopyKey.readyToLog(nil, duration, in: .miles)
        == Forms(
          shown: "48:12 today is ready to log", said: "48 minutes 12 seconds today is ready to log"
        )
    )
  }

  @Test func `a page has its posts, what follows it and how many are followed`() {
    let day = RunDay(
      startedAt: Date(timeIntervalSince1970: 1_766_404_800), observedZone: "America/Chicago",
      runnerZone: nil
    )
    let conditions = Post.Conditions(range: range(3.3, 7.8), sky: "Clear", isProviders: false)
    let post = Post(
      id: "kit-1", handle: "dana_k", isOwn: true, day: day, distance: Distance(metres: 5000),
      isIndoor: true, device: "Forerunner 265", conditions: conditions, verdict: .bitWarm,
      photos: ["one", "two"], isUnderReview: true
    )
    let page = FeedPage(posts: [post], next: "cursor", following: 3)

    #expect(page.posts == [post])
    #expect(page.next == "cursor")
    #expect(page.following == 3)
    #expect(post.id == "kit-1")
    #expect(post.handle == "dana_k")
    #expect(post.isOwn)
    #expect(post.day == day)
    #expect(post.distance == Distance(metres: 5000))
    #expect(post.isIndoor)
    #expect(post.device == "Forerunner 265")
    #expect(post.conditions == conditions)
    #expect(post.verdict == .bitWarm)
    #expect(post.photos == ["one", "two"])
    #expect(post.isUnderReview)
  }

  private func range(_ low: Double, _ high: Double) -> TemperatureRange {
    TemperatureRange(low: Temperature(celsius: low), high: Temperature(celsius: high))
  }
}
