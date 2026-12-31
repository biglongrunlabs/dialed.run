public import DialedDesignCore
public import DialedOutbox
public import DialedPlatform
public import Observation
import DialedAPI
import DialedDomain

/// The photo of a piece that is in the closet already (iOS-2 item 10e): one is
/// added, replaced or removed there and then.
@MainActor
@Observable
public final class PiecePhotoModel {
  /// The one on its way, or that did not go.
  public let queue: PhotoQueue
  /// "Remove this photo?" is open.
  public var isAsking = false
  public private(set) var removing = ControlModel()
  private let id: String
  private let photos: any PhotoRemoval
  private let drafts: Drafts
  private let changed: @MainActor () async -> Void
  private let askGate: @MainActor () async -> Void

  /// `queue` holds one photo. `changed` reads the piece again. `askGate` asks
  /// the app's root what is unfinished, for a refusal that says something is.
  public init(
    of id: String, queue: PhotoQueue, photos: any PhotoRemoval, drafts: Drafts,
    changed: @escaping @MainActor () async -> Void,
    askGate: @escaping @MainActor () async -> Void
  ) {
    self.id = id
    self.queue = queue
    self.photos = photos
    self.drafts = drafts
    self.changed = changed
    self.askGate = askGate
  }

  /// What is asked before the piece's page goes: the photo is on its way and may
  /// be on the piece already, or it did not go and is lost.
  public var closeQuestion: CloseQuestion? {
    if queue.isSending {
      return CloseQuestion(mayBeSaved: nil)
    }
    return queue.photos.isEmpty ? nil : CloseQuestion(.blur(.discardQuestion))
  }

  /// A photo was chosen and its blur checked. The piece keeps the one it had
  /// until this one is there.
  public func use(_ photo: BlurredPhoto) async {
    queue.add(photo)
    await send()
  }

  /// Also what Try again does.
  public func send() async {
    if await queue.send(to: .piece(id: id)) {
      await changed()
    }
  }

  /// The runner goes on without the photo that did not go.
  public func leave() {
    for photo in queue.photos {
      queue.remove(photo.id)
    }
  }

  /// Remove photo was pressed. `version` is the photo that was on screen.
  public func remove(_ version: String) async {
    guard removing.begin() else { return }
    do {
      try await drafts.sending { try await photos.removePhoto(ofPiece: id, version: version) }
      close()
      await changed()
    } catch let failure as APIFailure {
      await refuse(failure)
    } catch {
      removing.finish()
    }
  }

  private func close() {
    removing.finish()
    isAsking = false
  }

  private func refuse(_ failure: APIFailure) async {
    if case let .refused(problem) = failure, [.notFound, .conflict].contains(problem.code) {
      // The piece is gone, or another photo was put on since. Its page shows
      // either, and a photo is removed only once it was seen.
      close()
      await changed()
      return
    }
    guard let cause = PhotoRefusal(failure).cause else {
      close()
      await askGate()
      return
    }
    removing.fail(because: cause.text)
  }
}
