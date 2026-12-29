import DialedAPI
import DialedDomain

/// Puts what the runner wore on their run, however many tries it takes.
///
/// A try whose answer was lost may have landed. The same kit sent again under
/// the same key is then answered as saved. Another kit is another thing to
/// save (#2269), so it never goes under that key: a kit the run has by then is
/// changed, and a run with none gets it under a key of its own. The server
/// answers a run that has a kit with that one, whatever was sent, so what comes
/// back is compared each time. Only a kit that was sent from here is changed:
/// any other was chosen elsewhere since, and stays.
@MainActor
final class KitSender {
  /// The audiences of the tries that may have landed.
  private(set) var tried: Set<WritableAudience>
  private let runID: String
  private let service: any LogService
  private let makeKey: @Sendable () -> String
  private var key: String
  private var sent: [KitToSend] = []
  private var hasChanged = false

  /// `tried` is what an earlier screen sent for this run without an answer.
  init(
    runID: String, tried: Set<WritableAudience>, service: any LogService,
    makeKey: @escaping @Sendable () -> String
  ) {
    self.runID = runID
    self.tried = tried
    self.service = service
    self.makeKey = makeKey
    key = makeKey()
  }

  /// Answers the kit's id. `chosen` is the audience, where the runner picked
  /// it here: a kit from elsewhere is then seen by no more than that.
  func send(_ kit: KitToSend, chosen: WritableAudience?) async throws -> String {
    hasChanged = hasChanged || sent.contains { $0 != kit }
    sent.append(kit)
    if hasChanged {
      if let kitID = try await service.kitOptions(for: runID).kitID {
        try await settle(kitID, on: kit, chosen: chosen)
        return kitID
      }
      key = makeKey()
    }
    let kitID = try await trying(kit.audience) {
      try await service.attachKit(kit, to: runID, key: key)
    }
    try await settle(kitID, on: kit, chosen: chosen)
    return kitID
  }

  private func settle(
    _ kitID: String, on kit: KitToSend, chosen: WritableAudience?
  ) async throws {
    let saved = try await service.kit(kitID)
    let found = KitToSend(pieceIDs: saved.pieces.map(\.id), audience: saved.answer.audience)
    if isOurs(found, now: kit.audience) {
      // This read may be behind an earlier change, so a kit that was changed
      // here is sent also where it looks right.
      if hasChanged {
        try await change(kitID, to: kit, revision: saved.revision)
      }
    } else if let chosen, found.audience.isWider(than: chosen) {
      let narrower = KitToSend(pieceIDs: found.pieceIDs, audience: chosen)
      try await change(kitID, to: narrower, revision: saved.revision)
    }
  }

  /// One that was sent from here, which may have been narrowed since to what is
  /// asked for now (`OwedAudiences`).
  private func isOurs(_ found: KitToSend, now audience: WritableAudience) -> Bool {
    sent.contains { kit in
      Set(kit.pieceIDs) == Set(found.pieceIDs)
        && (kit.audience == found.audience || audience == found.audience)
    }
  }

  private func change(_ kitID: String, to kit: KitToSend, revision: Int) async throws {
    try await trying(kit.audience) {
      try await service.changeKit(kitID, to: kit, revision: revision)
    }
  }

  private func trying<Answer>(
    _ audience: WritableAudience, _ send: () async throws -> Answer
  ) async throws -> Answer {
    let (isNew, _) = tried.insert(audience)
    do {
      return try await send()
    } catch {
      if isNew, !mayHaveLanded(error) {
        tried.remove(audience)
      }
      throw error
    }
  }
}
