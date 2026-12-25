@testable import DialedDomain
import Testing

struct CallFile: Decodable {
  struct Word: Decodable { let key: String, out: String }
  struct DayWord: Decodable { let day: String, out: String }
  struct EffortWord: Decodable { let effort: String, out: String }
  struct Clock: Decodable { let time: String, isUtc: Bool, out: String }
  struct Pill: Decodable { let day: String, time: String, isUtc: Bool, shown: String, said: String }
  struct When: Decodable {
    let day: String, time: String, isUtc: Bool, effort: String, shown: String, said: String
  }

  struct EffortLine: Decodable { let unit: TempUnit, shown: String, said: String }
  struct More: Decodable { let count: Int, shown: String, said: String }
  struct Counted: Decodable { let counted: Int, threshold: Int, out: String }
  struct Runners: Decodable {
    let runners: Int, dialed: Int, windowDays: Int, shown: String, said: String
  }

  let words: [Word]
  let dayWords: [DayWord]
  let effortWords: [EffortWord]
  let clockWords: [Clock]
  let pillWords: [Pill]
  let whenWords: [When]
  let effortLineWords: [EffortLine]
  let moreWords: [More]
  let countedWords: [Counted]
  let runnersWords: [Runners]
}

/// The Call says what the website says, for the same hour and the same runs.
struct CallWordsTests {
  private let web: CallFile

  init() throws {
    web = try Golden("call").file
  }

  private func hour(_ day: String, _ time: String, isUTC: Bool) throws -> CallHour {
    try CallHour(day: #require(CallDay(rawValue: day)), time: #require(ClockTime(time)), isUTC: isUTC)
  }

  @Test func `every word is the website's, and it has no others`() {
    let ours = CallCopy.allCases.map { "\($0): \($0.rawValue)" }
    #expect(Set(ours) == Set(web.words.map { "\($0.key): \($0.out)" }))
  }

  @Test func `days and efforts are the API's, in its order, with the website's words`() {
    #expect(CallDay.allCases.map(\.rawValue) == web.dayWords.map(\.day))
    #expect(CallDay.allCases.map(\.label) == web.dayWords.map(\.out))
    #expect(Effort.allCases.map(\.rawValue) == web.effortWords.map(\.effort))
    #expect(Effort.allCases.map(\.label) == web.effortWords.map(\.out))
  }

  @Test func `a clock reads as the website's`() throws {
    for row in web.clockWords {
      let time = try #require(ClockTime(row.time))
      #expect(time.words(isUTC: row.isUtc) == row.out)
      #expect(time.written == row.time)
    }
  }

  @Test func `the hour reads as the website's, alone and with its effort`() throws {
    for row in web.pillWords {
      let hour = try hour(row.day, row.time, isUTC: row.isUtc)
      #expect(hour.forms == Forms(shown: row.shown, said: row.said))
    }
    for row in web.whenWords {
      let effort = try #require(Effort(rawValue: row.effort))
      let hour = try hour(row.day, row.time, isUTC: row.isUtc)
      #expect(hour.forms(at: effort) == Forms(shown: row.shown, said: row.said))
    }
  }

  @Test func `the effort line is in the runner's unit`() {
    for row in web.effortLineWords {
      #expect(Effort.line(in: row.unit) == Forms(shown: row.shown, said: row.said))
    }
    #expect(web.effortLineWords.count == TempUnit.allCases.count)
  }

  @Test func `counts read as the website's`() {
    for row in web.moreWords {
      #expect(CallCopy.more(row.count) == Forms(shown: row.shown, said: row.said))
    }
    for row in web.countedWords {
      let count = count(remaining: row.threshold - row.counted, of: row.threshold)
      #expect(count.counted == row.out)
    }
    for row in web.runnersWords {
      let runners = RunnersMatched(
        matched: row.runners, dialed: row.dialed, windowDays: row.windowDays
      )
      #expect(runners.forms == Forms(shown: row.shown, said: row.said))
    }
  }

  private func count(remaining: Int, of threshold: Int, hasVerdicts: Bool = true) -> CallCount {
    CallCount(
      title: "Until your first Call", remaining: remaining, noun: "more verdicts",
      threshold: threshold, hasVerdicts: hasVerdicts, coverage: []
    )
  }

  @Test func `none counted is said to a runner who has given a verdict`() {
    #expect(count(remaining: 3, of: 3).isNoneCounted)
    #expect(!count(remaining: 3, of: 3, hasVerdicts: false).isNoneCounted)
    #expect(!count(remaining: 2, of: 3).isNoneCounted)
  }

  @Test func `a rung counts its verdicts, or has none yet`() {
    let band = Forms("50–59°")
    #expect(CoverageRung(floorC: 10, band: band, verdicts: 0).count == nil)
    #expect(CoverageRung(floorC: 10, band: band, verdicts: 1).count == "1 verdict")
    #expect(CoverageRung(floorC: 10, band: band, verdicts: 3).count == "3 verdicts")
    #expect(CoverageRung(floorC: 10, band: band, verdicts: 3).id == 10)
  }

  @Test(arguments: ["", "06", "24:00", "06:60", "-1:00", "06:15:00", "a:b", "06:-1", "6:x:15"])
  func `what is not a time of day is none`(written: String) {
    #expect(ClockTime(written) == nil)
  }

  @Test func `times are in the order of the day`() throws {
    let times = try ["12:00", "06:45", "06:15"].map { try #require(ClockTime($0)) }
    #expect(times.sorted().map(\.written) == ["06:15", "06:45", "12:00"])
  }

  @Test func `a start is set by hand from 4:00 AM to 10:00 PM, a quarter hour apart`() {
    #expect(ClockTime.settable.lowerBound.written == "04:00")
    #expect(ClockTime.settable.upperBound.written == "22:00")
    #expect(ClockTime.minutesApart == 15)
  }

  @Test func `an ask says only what the runner chose`() {
    let ask = CallAsk(effort: .race)
    #expect(ask.day == nil)
    #expect(ask.time == nil)
    #expect(ask.effort == .race)
  }

  @Test func `a piece's line is drawn with no brackets`() {
    let sent = Forms(shown: "DIALED [8 OF 9] · [32–41°]", said: "Dialed 8 of 9, 32 to 41 degrees")
    let piece = TheCall.Piece(id: "P1", name: "Tee", line: sent)
    #expect(piece.line == Forms(shown: "DIALED 8 OF 9 · 32–41°", said: sent.said))
  }

  @Test func `two Calls differ when any part does`() throws {
    let call = try whole(verdicts: 3)
    #expect(try call == whole(verdicts: 3))
    #expect(try call != whole(verdicts: 4))
  }

  @Test func `a new Call is said by its hour, its effort and its verb`() throws {
    #expect(try whole(verdicts: 3).said == "Today, 6:15 AM, easy. Wear this")
  }

  private func whole(verdicts: Int) throws -> TheCall {
    try TheCall(
      hour: hour("today", "06:15", isUTC: false), usual: nil, effort: .easy, unit: .celsius,
      headline: CallHeadline(verb: "Wear this", title: Forms("Sure"), body: nil, noForecast: nil),
      reading: .init(feels: Forms("Feels 2°"), air: Forms("AIR 5°")),
      pieces: [.init(id: "P1", name: nil, line: Forms("3 RUNS"))], paragraph: nil, runners: nil,
      whyNots: [.init(id: "P2", question: "Why not the cap?", answer: "Too warm.")],
      coverage: [CoverageRung(floorC: 0, band: Forms("0–5°"), verdicts: verdicts)]
    )
  }
}

struct CallHeadlineTests {
  private let title = Forms(shown: "CONFIDENT · [9 RUNS] IN BAND", said: "Confident, 9 runs in band")

  @Test func `a Call from the runner's own runs says how sure it is, with no brackets`() {
    let headline = CallHeadline(verb: "Wear this", title: title, body: nil, noForecast: nil)
    let confidence = Forms(shown: "CONFIDENT · 9 RUNS IN BAND", said: title.said)
    #expect(headline.basis == .own(confidence: confidence))
    #expect(headline.tag == nil)
    #expect(headline.said == "Wear this")
  }

  @Test func `a borrowed Call is tagged, and says whose runs it leans on`() {
    let why = Forms("You have 2 runs in [38–46°].")
    let headline = CallHeadline(
      verb: "Probably wear", title: Forms("Borrowed call"), body: why, noForecast: nil
    )
    #expect(headline.basis == .borrowed(tag: "Borrowed call", why: why.withoutBrackets))
    #expect(headline.said == "Borrowed call, Probably wear")
  }

  @Test func `no forecast is said before anything else`() {
    let runs = Forms(shown: "PROBABLE · 22 RUNS", said: "Probable, 22 runs")
    let headline = CallHeadline(
      verb: "Probably wear", title: title, body: Forms("Borrowed"), noForecast: runs
    )
    #expect(headline.basis == .noForecast(confidence: runs))
    #expect(headline.said == "No forecast, Probably wear")
  }
}
