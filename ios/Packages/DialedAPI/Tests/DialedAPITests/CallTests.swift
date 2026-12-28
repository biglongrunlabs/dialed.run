@testable import DialedAPI
import DialedDomain
import DialedPlatform
import DialedTestSupport
import Foundation
import HTTPTypes
import Testing

struct CallTests {
  private let server = StubServer()

  private static var kept: [String: Any] {
    [
      "state": "call", "title": forms("PROBABLE · [2 RUNS]", "Probable, 2 runs"),
      "verb": "Probably wear", "pieces": [], "whyNots": [], "day": "tomorrow", "at": "06:15",
      "inUtc": false, "effort": "easy", "temperatureUnit": "f", "coverage": []
    ]
  }

  private static func forms(_ shown: String, _ said: String) -> [String: String] {
    ["shown": shown, "said": said]
  }

  /// What the client reads of an answer: the smallest Call with `more` laid
  /// over it.
  private func answer(
    _ data: [String: Any] = kept, more: [String: Any] = [:], asking ask: CallAsk = CallAsk()
  ) async throws -> CallAnswer {
    let body = try JSONSerialization.data(
      withJSONObject: ["data": data.merging(more) { _, new in new }]
    )
    server.answer = .init(body: String(bytes: body, encoding: .utf8))
    let sessions = SessionStore(keychain: MemoryKeychain())
    try await sessions.signIn(#require(SessionToken("bearer")))
    let client = try DialedClient(
      server: #require(URL(string: "https://api.test")), sessions: sessions, transport: server
    )
    return try await client.call(ask)
  }

  private func clock(_ written: String) throws -> ClockTime {
    try #require(ClockTime(written))
  }

  @Test func `a count has the threshold the server keeps`() async throws {
    let answer = try await answer([
      "state": "count", "title": "Until your first Call", "remaining": 11, "threshold": 15,
      "noun": "more verdicts", "hasVerdicts": true,
      "coverage": [["bandFloorC": 5, "label": "41–50°", "said": "41 to 50 degrees", "verdicts": 4]]
    ])
    let expected = CallCount(
      title: "Until your first Call", remaining: 11, noun: "more verdicts", threshold: 15,
      hasVerdicts: true,
      coverage: [
        CoverageRung(
          floorC: 5, band: Forms(shown: "41–50°", said: "41 to 50 degrees"), verdicts: 4
        )
      ]
    )
    #expect(answer == .count(expected))
  }

  @Test func `a Call may have no more than its verb`() async throws {
    let title = Forms(shown: "PROBABLE · [2 RUNS]", said: "Probable, 2 runs")
    let expected = try TheCall(
      hour: CallHour(day: .tomorrow, time: clock("06:15"), isUTC: false), usual: nil,
      effort: .easy, unit: .fahrenheit,
      headline: CallHeadline(verb: "Probably wear", title: title, body: nil, noForecast: nil),
      reading: nil, pieces: [], paragraph: nil, runners: nil, whyNots: [], coverage: []
    )
    #expect(try await answer() == .call(expected))
  }

  @Test func `a Call may have everything`() async throws {
    let answer = try await answer(more: [
      "body": Self.forms("You have [1 run].", "You have 1 run."),
      "noForecast": Self.forms("PROBABLE · 22 RUNS", "Probable, 22 runs"),
      "pieces": [
        ["pieceId": "P1", "name": "Tee", "line": Self.forms("DIALED [2 OF 3]", "Dialed 2 of 3")],
        ["pieceId": "P2", "line": Self.forms("1 RUN", "1 run")]
      ],
      "paragraph": "It's damp.",
      "whyNots": [["pieceId": "P3", "question": "Why not the cap?", "answer": "Too warm."]],
      "day": "today", "at": "13:00", "usual": "06:30", "inUtc": true, "effort": "race",
      "temperatureUnit": "c",
      "reading": [
        "feels": Self.forms("Feels 2° damp", "Feels 2 degrees, damp"),
        "air": Self.forms("AIR 5°", "Air 5 degrees")
      ],
      "runners": ["matched": 7, "dialed": 4, "windowDays": 14],
      "coverage": [["bandFloorC": 0, "label": "0–5°", "said": "0 to 5 degrees", "verdicts": 0]]
    ])
    let expected = try TheCall(
      hour: CallHour(day: .today, time: clock("13:00"), isUTC: true), usual: clock("06:30"),
      effort: .race, unit: .celsius,
      headline: CallHeadline(
        verb: "Probably wear", title: Forms("not read"),
        body: Forms("not read"),
        noForecast: Forms(shown: "PROBABLE · 22 RUNS", said: "Probable, 22 runs")
      ),
      reading: .init(
        feels: Forms(shown: "Feels 2° damp", said: "Feels 2 degrees, damp"),
        air: Forms(shown: "AIR 5°", said: "Air 5 degrees")
      ),
      pieces: [
        .init(id: "P1", name: "Tee", line: Forms(shown: "DIALED 2 OF 3", said: "Dialed 2 of 3")),
        .init(id: "P2", name: nil, line: Forms(shown: "1 RUN", said: "1 run"))
      ],
      paragraph: "It's damp.",
      runners: RunnersMatched(matched: 7, dialed: 4, windowDays: 14),
      whyNots: [.init(id: "P3", question: "Why not the cap?", answer: "Too warm.")],
      coverage: [
        CoverageRung(floorC: 0, band: Forms(shown: "0–5°", said: "0 to 5 degrees"), verdicts: 0)
      ]
    )
    #expect(answer == .call(expected))
  }

  @Test func `a borrowed Call has the sentence that says so`() async throws {
    let answer = try await answer(more: [
      "title": Self.forms("Borrowed call", "Borrowed call"),
      "body": Self.forms("You have [1 run].", "You have 1 run.")
    ])
    guard case let .call(call) = answer else {
      Issue.record("\(answer)")
      return
    }
    let why = Forms(shown: "You have 1 run.", said: "You have 1 run.")
    #expect(call.headline.basis == .borrowed(tag: "Borrowed call", why: why))
  }

  @Test(arguments: [
    (CallAsk(), "/v1/call"),
    (CallAsk(day: .today, time: .now, effort: .workout), "/v1/call?day=today&at=now&effort=workout"),
    (CallAsk(day: .tomorrow, time: ClockTime("06:15").map(CallAsk.Time.clock)),
     "/v1/call?day=tomorrow&at=06%3A15")
  ])
  func `what is left out is the server's to choose`(ask: CallAsk, path: String) async throws {
    _ = try await answer(asking: ask)
    #expect(server.requests.map(\.path) == [path])
  }

  @Test(arguments: [
    ("day", "someday"), ("effort", "tempo"), ("temperatureUnit", "k"), ("at", "25:00")
  ])
  func `a word this build does not know is a failure`(key: String, word: String) async throws {
    await #expect(throws: APIFailure.unreadable(status: 200)) {
      _ = try await answer(more: [key: word])
    }
  }
}
