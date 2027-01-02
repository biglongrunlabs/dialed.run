import DialedAdapters
import DialedDomain
import DialedMedia
import DialedOutbox
import Foundation
import Gates
import Log
import LogFeatureUI
import Media
import MediaFeatureUI
import SwiftUI

/// The models of one run being logged, with the photos of its kit.
struct LoggingRun {
  let flow: LogFlowModel
  let photos: PhotoQueue
  let step: PhotoStepModel
}

extension CompositionRoot {
  func loggingRun(_ run: any RunBeingLogged, root: RootModel) -> LoggingRun {
    let photos = photoQueue(limit: PhotoLimits.perKit, root: root)
    let flow = LogFlowModel(
      source: run,
      context: LogContext(
        service: services, drafts: root.drafts, owed: owed, askGate: { await root.askAgain() },
        pause: { try await Task.sleep(for: $0) }
      ),
      makeKey: { [clock] in Self.attachKey(at: clock.now()) },
      photos: KitPhotos(
        held: { photos.photos.count }, send: { await photos.send(to: .kit(id: $0)) },
        discard: { photos.discard() }
      )
    )
    return LoggingRun(flow: flow, photos: photos, step: photoStep { photos.add($0) })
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

/// Logging a run, with the photos of its kit. It keeps the first models it is
/// given for as long as it is on screen.
struct LogRunFlow: View {
  @State private var logging: LoggingRun
  private let photo: PiecePhoto
  private let close: () -> Void

  init(_ logging: LoggingRun, photo: @escaping PiecePhoto, close: @escaping () -> Void) {
    _logging = State(initialValue: logging)
    self.photo = photo
    self.close = close
  }

  var body: some View {
    LogFlowView(model: logging.flow, photo: photo, close: close) { isSending in
      KitPhotosRow(logging.step, logging.photos, isSending: isSending)
    }
    .photoStep(logging.step)
  }
}
