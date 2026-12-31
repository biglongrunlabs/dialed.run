public import DialedDomain

public extension DialedClient {
  /// What to wear for an hour, or how many verdicts are left before there is a
  /// Call.
  func call(_ ask: CallAsk) async throws -> CallAnswer {
    try await answered {
      let sent = try await api.call(query: .init(asking: ask)).ok.body.json
      return switch try Self.known(sent.data.value1) {
      case let .count(count): .count(CallCount(sent: count))
      case let .call(call): try .call(Self.read(call))
      }
    }
  }

  /// A day, an effort or a unit this build does not know is a failure: the
  /// kit would be read as one for another run.
  private static func read(_ sent: Components.Schemas.CallDataCall) throws -> TheCall {
    try TheCall(
      hour: CallHour(
        day: known(sent.day.value1.flatMap { CallDay(rawValue: $0.rawValue) }),
        time: known(ClockTime(sent.at)), isUTC: sent.inUtc
      ),
      usual: sent.usual.flatMap(ClockTime.init),
      effort: known(sent.effort.value1.flatMap { Effort(rawValue: $0.rawValue) }),
      unit: known(sent.temperatureUnit.value1.flatMap { TempUnit(rawValue: $0.rawValue) }),
      headline: CallHeadline(
        verb: sent.verb, title: Forms(shown: sent.title.shown, said: sent.title.said),
        body: sent.body.map { Forms(shown: $0.shown, said: $0.said) },
        noForecast: sent.noForecast.map { Forms(shown: $0.shown, said: $0.said) }
      ),
      reading: sent.reading.map {
        .init(
          feels: Forms(shown: $0.feels.shown, said: $0.feels.said),
          air: Forms(shown: $0.air.shown, said: $0.air.said)
        )
      },
      pieces: sent.pieces.map {
        .init(
          id: $0.pieceId, name: $0.name, line: Forms(shown: $0.line.shown, said: $0.line.said)
        )
      },
      paragraph: sent.paragraph,
      runners: sent.runners.map {
        RunnersMatched(matched: $0.matched, dialed: $0.dialed, windowDays: $0.windowDays)
      },
      whyNots: sent.whyNots.map {
        .init(id: $0.pieceId, question: $0.question, answer: $0.answer)
      },
      coverage: sent.coverage.map {
        CoverageRung(
          floorC: $0.bandFloorC, band: Forms(shown: $0.label, said: $0.said), verdicts: $0.verdicts
        )
      }
    )
  }
}

private extension Operations.Call.Input.Query {
  init(asking ask: CallAsk) {
    let time: String? =
      switch ask.time {
      case .now: "now"
      case let .clock(time): time.written
      case nil: nil
      }
    self.init(
      day: ask.day.flatMap { .init(rawValue: $0.rawValue) }, at: time,
      effort: ask.effort.flatMap { .init(rawValue: $0.rawValue) }
    )
  }
}

private extension CallCount {
  init(sent count: Components.Schemas.CallDataCount) {
    self.init(
      title: count.title, remaining: count.remaining, noun: count.noun, threshold: count.threshold,
      hasVerdicts: count.hasVerdicts,
      coverage: count.coverage.map {
        CoverageRung(
          floorC: $0.bandFloorC, band: Forms(shown: $0.label, said: $0.said), verdicts: $0.verdicts
        )
      }
    )
  }
}
