import DialedAdapters
import DialedDomain
import DialedMedia
import Foundation
import Gates
import Log

extension CompositionRoot {
  func logFlowModel(_ run: any RunBeingLogged, root: RootModel) -> LogFlowModel {
    LogFlowModel(
      source: run,
      context: LogContext(
        service: services, drafts: root.drafts, owed: owed, askGate: { await root.askAgain() },
        pause: { try await Task.sleep(for: $0) }
      ),
      makeKey: { [clock] in Self.attachKey(at: clock.now()) }
    )
  }

  /// The API takes a ULID as a new row's key, which is what a run's id is.
  private nonisolated static func attachKey(at time: Date) -> String {
    var generator = SystemRandomNumberGenerator()
    return RunID(at: time, using: &generator).text
  }

  func piecePhoto(_ id: String, version: String?) async throws -> Data {
    try await photos.photo(.piece(id: id, size: .card, version: version))
  }
}
