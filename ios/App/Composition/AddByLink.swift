import Closet
import DialedAdapters
import DialedDomain
import Foundation
import Gates

extension CompositionRoot {
  /// One add, with a key of its own.
  func addByLinkModel(
    beside pieces: [ClosetPiece], in units: Units, root: RootModel
  ) -> AddByLinkModel {
    var generator = SystemRandomNumberGenerator()
    let key = RunID(at: clock.now(), using: &generator).text
    return AddByLinkModel(
      key: key, units: units, pieces: pieces, service: services, clock: clock, zone: .current,
      wait: { try await Task.sleep(for: $0) },
      drafts: root.drafts, askGate: { await root.askAgain() }
    )
  }
}
