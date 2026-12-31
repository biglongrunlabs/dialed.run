public import DialedDomain

public extension DialedClient {
  /// Where the runner's profile says they run.
  func feedPlace() async throws -> FeedPlace {
    let answer = try await answered { try await api.feedPlace().ok.body.json }
    return FeedPlace(
      spot: answer.data.place.map { Spot(latitude: $0.lat, longitude: $0.lng) },
      city: answer.data.city
    )
  }

  /// What other runners wore in the weather there now. Nothing before there is
  /// a reading.
  func wornNow(at spot: Spot) async throws -> WornNow? {
    let answer = try await answered {
      try await api.feedConditions(query: .init(lat: spot.latitude, lng: spot.longitude)).ok.body.json
    }
    return answer.data.conditions.map { sent in
      WornNow(
        feels: sent.feelsLikeC, low: sent.minFeelsLikeC, high: sent.maxFeelsLikeC,
        precipitation: sent.precip.value1?.rawValue, days: sent.windowDays,
        matched: sent.matched.map { matched in
          WornNow.Matched(
            runners: matched.runners,
            groups: matched.groups.compactMap { row in
              WornGroup(row.group.value1?.rawValue, runners: row.runners, row.share.value1?.rawValue)
            },
            summary: matched.summary
          )
        }
      )
    }
  }

  /// The same at the place the runner saved, for the feed's one line: nothing
  /// where too few matched.
  func savedWornNow() async throws -> WornNow? {
    let answer = try await answered { try await api.savedConditions().ok.body.json }
    return answer.data.conditions.map { sent in
      WornNow(
        feels: sent.feelsLikeC, low: sent.minFeelsLikeC, high: sent.maxFeelsLikeC,
        precipitation: sent.precip.value1?.rawValue, days: sent.windowDays,
        matched: sent.matched.map { matched in
          // The line has a count, and no groups.
          WornNow.Matched(runners: matched.runners, groups: [], summary: nil)
        }
      )
    }
  }
}

private extension WornNow {
  init(
    feels: Double, low: Double, high: Double, precipitation: String?, days: Int, matched: Matched?
  ) {
    self.init(
      feels: Temperature(celsius: feels),
      range: TemperatureRange(low: Temperature(celsius: low), high: Temperature(celsius: high)),
      precipitation: precipitation.flatMap(Precipitation.init), days: days, matched: matched
    )
  }
}

private extension WornGroup {
  /// Nothing for a group or a share this build does not know.
  init?(_ group: String?, runners: Int, _ share: String?) {
    guard let name = group.flatMap({ CopyKey.closetGroup($0) }),
          let share = share.flatMap(Share.init) else { return nil }
    self.init(name: name, runners: runners, share: share)
  }
}
