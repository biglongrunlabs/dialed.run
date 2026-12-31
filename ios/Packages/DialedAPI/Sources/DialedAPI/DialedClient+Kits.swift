public import DialedDomain
import Foundation

/// A kit on a run and its verdict (design 383).
public extension DialedClient {
  /// The runner's closet against a run.
  func kitOptions(for runID: String) async throws -> KitOptions {
    try await answered {
      let sent = try await api.kitOptions(path: .init(runId: runID)).ok.body.json.data
      return KitOptions(
        distance: Distance(metres: sent.distanceM),
        conditions: sent.conditions.map(RunConditions.init(sent:)),
        isWeatherPending: sent.weatherPending, kitID: sent.kitId,
        audience: WritableAudience(sent: sent.visibility.value1?.rawValue),
        groups: sent.groups.map { group in
          KitGroup(
            name: Sent.word(group.group.value2), pieces: group.pieces.map(KitOption.init(sent:))
          )
        }
      )
    }
  }

  /// The runner's own kit worn nearest a run's conditions, when there is one.
  func suggestedKit(for runID: String) async throws -> SuggestedKit? {
    try await answered {
      let sent = try await api.suggestedKit(path: .init(runId: runID)).ok.body.json.data
      return sent.kit.map { kit in
        SuggestedKit(
          pieceIDs: kit.pieceIds,
          day: RunDay(startedAt: kit.startedAt, observedZone: kit.timeZone, runnerZone: nil),
          conditions: RunConditions(sent: kit.conditions)
        )
      }
    }
  }

  /// Puts a kit on a run, once for each `key`, and answers its id. A run that
  /// has a kit keeps it, and answers that one.
  func attachKit(_ kit: KitToSend, to runID: String, key: String) async throws -> String {
    try await answered {
      try await api.attachKit(
        headers: .init(idempotencyKey: key),
        body: .json(.init(
          runId: runID, pieceIds: kit.pieceIDs,
          visibility: .init(rawValue: kit.audience.sent.rawValue)
        ))
      ).created.body.json.data.id
    }
  }

  /// Makes a kit the one given, whole. Refused when the kit has changed since
  /// `revision`, unless it is this one already.
  func changeKit(_ id: String, to kit: KitToSend, revision: Int) async throws {
    try await answered {
      _ = try await api.changeKitPieces(
        path: .init(kitId: id),
        body: .json(.init(
          pieceIds: kit.pieceIDs, visibility: .init(rawValue: kit.audience.sent.rawValue),
          revision: revision
        ))
      ).ok
    }
  }

  func kit(_ id: String) async throws -> Kit {
    try await answered { try await Kit(sent: api.kit(path: .init(kitId: id)).ok.body.json.data) }
  }

  /// Saves how a kit felt. Sent again after it landed, it is answered as saved.
  func submitVerdict(_ verdict: VerdictToSend, on kitID: String) async throws {
    try await answered {
      let body = Operations.SubmitVerdict.Input.Body.JsonPayload(sending: verdict)
      _ = try await api.submitVerdict(path: .init(kitId: kitID), body: .json(body)).ok
    }
  }

  /// How a kit's pieces, and the runner's tags, have done in a band.
  func record(of kitID: String, in band: Band) async throws -> BandRecord {
    try await answered {
      let sent = try await api.kitSignals(
        path: .init(kitId: kitID), query: .init(bandFloorC: Double(band.floorC))
      ).ok.body.json.data
      let pieces = sent.pieces.map { piece in
        (piece.pieceId, BandRecord.Piece(
          runs: piece.total, dialed: piece.dialed, colder: piece.colder, warmer: piece.warmer
        ))
      }
      let tags = sent.tags.compactMap { used in
        EntryTag(rawValue: Sent.word(used.tag.value2)).map { ($0, used.uses) }
      }
      return BandRecord(
        pieces: Dictionary(pieces) { _, last in last }, tags: Dictionary(tags) { _, last in last }
      )
    }
  }

  /// The runner's verdicts in a band, but not the one on `kitID`.
  func verdicts(in band: Band, except kitID: String) async throws -> [Verdict: Int] {
    try await answered {
      let sent = try await api.bandVerdicts(
        query: .init(bandFloorC: Double(band.floorC), excludeKitId: kitID)
      ).ok.body.json.data
      let counts = sent.compactMap { counted in
        Verdict(sent: counted.verdict.value2).map { ($0, counted.count) }
      }
      return Dictionary(counts) { _, last in last }
    }
  }

  /// How many of the runner's kits in a band wore a piece.
  func wear(of pieceID: String, in band: Band) async throws -> BandWear {
    try await answered {
      let sent = try await api.closetPieceWear(
        path: .init(pieceId: pieceID), query: .init(bandFloorC: Double(band.floorC))
      ).ok.body.json.data
      return BandWear(worn: sent.worn, total: sent.total)
    }
  }

  /// Whether the runner's runs count in the anonymous totals.
  func countsInTotals() async throws -> Bool {
    try await answered { try await api.accountTotals().ok.body.json.countInTotals }
  }
}

private enum Sent {
  /// A word the contract leaves open. Any string is one, so it is always
  /// there, though its generated type cannot say so.
  static func word(_ sent: String?) -> String {
    [sent].compactMap(\.self).joined()
  }
}

/// The API's own words for a verdict, which are not the stored tokens.
private typealias SentVerdict = Operations.SubmitVerdict.Input.Body.JsonPayload.VerdictPayload

private extension Verdict {
  var sent: SentVerdict {
    switch self {
    case .wayCold: .wayCold
    case .bitCold: .aBitCold
    case .dialed: .dialed
    case .bitWarm: .aBitWarm
    case .wayWarm: .wayWarm
    }
  }
}

private extension RunConditions {
  init(sent: Components.Schemas.RunConditions) {
    self.init(
      temperature: Temperature(celsius: sent.tempC), feelsLike: Temperature(celsius: sent.feelsLikeC),
      sky: Sky(precipitation: sent.precipMm),
      coldest: Temperature(celsius: sent.span.minFeelsLikeC),
      warmest: Temperature(celsius: sent.span.maxFeelsLikeC),
      isProviders: sent.source.value1 == .visualcrossing
    )
  }
}

private extension KitOption {
  init(sent piece: Components.Schemas.KitOptions.DataPayload.GroupsPayloadPayload.PiecesPayloadPayload) {
    self.init(
      id: piece.id, name: piece.name, brand: piece.brand, kind: piece.kind, isMatch: piece.matches,
      photo: piece.photo.map { photo in
        let query = URLComponents(string: photo.card)?.queryItems
        return Photo(version: query?.first { $0.name == "v" }?.value)
      }
    )
  }
}

private extension Kit {
  init(sent kit: Components.Schemas.Kit.DataPayload) {
    let flags = kit.pieces.compactMap { piece in
      piece.flag?.value2.flatMap(PieceFlag.init(rawValue:)).map { (piece.id, $0) }
    }
    self.init(
      id: kit.id,
      day: RunDay(startedAt: kit.startedAt, observedZone: kit.timeZone, runnerZone: nil),
      distance: Distance(metres: kit.distanceM),
      conditions: kit.conditions.map(RunConditions.init(sent:)),
      pieces: kit.pieces.map { piece in
        KitPiece(
          id: piece.id, name: piece.name, category: Sent.word(piece.category.value2),
          layer: piece.layer?.value2
        )
      },
      answer: KitAnswer(
        verdict: Verdict(sent: kit.verdict?.value2),
        tags: Set(kit.tags.compactMap { EntryTag(rawValue: Sent.word($0.value2)) }),
        flags: Dictionary(flags) { _, last in last },
        effort: kit.effort?.chosen?.value2.flatMap(Effort.init(rawValue:)),
        audience: WritableAudience(sent: kit.visibility.value1?.rawValue)
      ),
      watchRating: kit.effort?.watchRpe, revision: kit.revision ?? 0
    )
  }
}

private extension WritableAudience {
  /// One this build does not know is read as private, which shows nobody who
  /// was not meant to see.
  init(sent word: String?) {
    self = Self.allCases.first { $0.sent.rawValue == word } ?? .private
  }

  var sent: Operations.SubmitVerdict.Input.Body.JsonPayload.VisibilityPayload {
    switch self {
    case .private: ._private
    case .runners: .shared
    case .world: ._public
    }
  }
}

private extension Operations.SubmitVerdict.Input.Body.JsonPayload {
  init(sending answer: VerdictToSend) {
    self.init(
      verdict: answer.verdict.sent, visibility: answer.audience.sent,
      tags: EntryTag.allCases.filter(answer.tags.contains).compactMap { .init(rawValue: $0.rawValue) },
      flags: answer.flags.map { flagged in
        .init(pieceId: flagged.pieceID, flag: flagged.flag.flatMap { .init(rawValue: $0.rawValue) })
      },
      effort: answer.effort.flatMap { .init(rawValue: $0.rawValue) },
      revision: answer.revision
    )
  }
}
