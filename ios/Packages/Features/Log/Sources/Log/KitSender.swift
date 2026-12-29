import DialedDomain

/// Puts what the runner wore on their run, however many tries it takes.
///
/// A try whose answer was lost may have landed. The same kit sent again under
/// the same key is then answered as saved. Another kit is another thing to
/// save (#2269), so it never goes under that key: a kit the run has by then is
/// changed, and a run with none gets it under a key of its own. The server
/// answers a run that has a kit with that one, whatever was sent, so what comes
/// back is compared each time.
@MainActor
final class KitSender {
  private let runID: String
  private let service: any LogService
  private let makeKey: @Sendable () -> String
  private var key: String
  private var sent: KitToSend?
  private var hasChanged = false

  init(runID: String, service: any LogService, makeKey: @escaping @Sendable () -> String) {
    self.runID = runID
    self.service = service
    self.makeKey = makeKey
    key = makeKey()
  }

  /// Answers the kit's id.
  func send(_ kit: KitToSend) async throws -> String {
    hasChanged = hasChanged || (sent != nil && sent != kit)
    sent = kit
    if hasChanged {
      if let kitID = try await service.kitOptions(for: runID).kitID {
        try await change(kitID, to: kit)
        return kitID
      }
      key = makeKey()
    }
    let kitID = try await service.attachKit(kit, to: runID, key: key)
    try await change(kitID, to: kit)
    return kitID
  }

  private func change(_ kitID: String, to kit: KitToSend) async throws {
    let saved = try await service.kit(kitID)
    if Set(saved.pieces.map(\.id)) == Set(kit.pieceIDs), saved.answer.audience == kit.audience {
      return
    }
    try await service.changeKit(kitID, to: kit, revision: saved.revision)
  }
}
