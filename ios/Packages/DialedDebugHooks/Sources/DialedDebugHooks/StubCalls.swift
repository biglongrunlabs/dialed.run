#if DEBUG
  import Call
  import DialedAPI
  import DialedDomain
  import Foundation

  extension StubServices {
    func call(_ ask: CallAsk) async throws -> CallAnswer {
      switch scenario {
      case .callLearning: .count(.learning(remaining: 11, hasVerdicts: true))
      case .callNoneCounted: .count(.learning(remaining: 15, hasVerdicts: true))
      case .callBorrowed: .call(.borrowed(ask))
      case .callNoForecast: .call(.noForecast(ask))
      case .callLoading: try await wait()
      case .callOffline: throw APIFailure.unreachable
      case .callThenOffline where ask != CallAsk(): throw APIFailure.unreachable
      default: .call(.confident(ask))
      }
    }

    private func wait() async throws -> CallAnswer {
      try await Task.sleep(for: .seconds(600))
      throw APIFailure.unreachable
    }
  }

  private extension CallCount {
    static func learning(remaining: Int, hasVerdicts: Bool) -> CallCount {
      CallCount(
        title: "Until your first Call", remaining: remaining, noun: "more verdicts",
        threshold: 15, hasVerdicts: hasVerdicts,
        coverage: remaining == 15 ? [] : CoverageRung.three
      )
    }
  }

  private extension CoverageRung {
    static let three = [(0, 1), (5, 0), (10, 3)].map { floorC, verdicts in
      let band = Band(containing: Temperature(celsius: floorC))
      return CoverageRung(floorC: floorC, band: band.forms(in: .fahrenheit), verdicts: verdicts)
    }
  }

  private extension TheCall {
    static func confident(_ ask: CallAsk) -> TheCall {
      answer(
        ask,
        CallHeadline(
          verb: "Wear this",
          title: Forms(shown: "CONFIDENT · [9 RUNS] IN BAND", said: "Confident, 9 runs in band"),
          body: nil, noForecast: nil
        ),
        reading: damp, paragraph: "It's damp, and your half-zip was dialed the last two times it was.",
        whyNots: ["Houdini Jacket", "Merino Tee", "Split Shorts", "Wool Gloves", "Trail Cap"]
      )
    }

    static func borrowed(_ ask: CallAsk) -> TheCall {
      answer(
        ask,
        CallHeadline(
          verb: "Probably wear", title: Forms("Borrowed call"),
          body: Forms(
            shown: "You have 1 run at 32–41°. This leans on other runners.",
            said: "You have 1 run at 32 to 41 degrees. This leans on other runners."
          ),
          noForecast: nil
        ),
        reading: damp, whyNots: ["Houdini Jacket"]
      )
    }

    static func noForecast(_ ask: CallAsk) -> TheCall {
      let runs = Forms(shown: "PROBABLE · 22 RUNS", said: "Probable, 22 runs")
      return answer(
        ask,
        CallHeadline(verb: "Probably wear", title: runs, body: nil, noForecast: runs),
        reading: nil, whyNots: []
      )
    }

    private static let damp = Reading(
      feels: Forms(shown: "Feels 36° damp", said: "Feels 36 degrees, damp"),
      air: Forms(shown: "AIR 41°", said: "Air 41 degrees")
    )

    private static let kit = [
      Piece(
        id: "1", name: "Janji Rover Half-zip",
        line: Forms(shown: "8 of 9 DIALED · LAST SUN", said: "8 of 9 dialed, last Sunday")
      ),
      Piece(
        id: "2", name: "Tracksmith Session Tights",
        line: Forms(shown: "6 of 7 DIALED", said: "6 of 7 dialed")
      ),
      Piece(id: "3", name: nil, line: Forms(shown: "3 RUNS", said: "3 runs"))
    ]

    private static func answer(
      _ ask: CallAsk, _ headline: CallHeadline, reading: Reading?, paragraph: String? = nil,
      whyNots: [String]
    ) -> TheCall {
      let usual = ClockTime("06:15")
      let asked: ClockTime? =
        switch ask.time {
        case let .clock(time): time
        case .now: ClockTime("09:30")
        case nil: usual
        }
      // A time written wrong above shows as 4:00, which no screen test expects.
      let time = asked ?? ClockTime.settable.lowerBound
      return TheCall(
        hour: CallHour(day: ask.day ?? .tomorrow, time: time, isUTC: false), usual: usual,
        effort: ask.effort ?? .easy, unit: .fahrenheit, headline: headline, reading: reading,
        pieces: kit, paragraph: paragraph,
        // The two come together: both are of a Call that has everything.
        runners: paragraph == nil ? nil : RunnersMatched(matched: 7, dialed: 4, windowDays: 3),
        whyNots: whyNots.map { name in
          WhyNot(
            id: name, question: "Why not the \(name)?",
            answer: "You ran a bit warm in it the last two times it was like this."
          )
        },
        coverage: CoverageRung.three
      )
    }
  }
#endif
