public import DialedDesignCore
public import DialedOutbox
public import DialedPlatform
public import Foundation
public import Observation
import DialedAPI

/// A photo that waits to be sent.
public struct QueuedPhoto: Identifiable, Sendable {
  /// Sent with every try, so that the server keeps it once.
  public let id: String
  let photo: BlurredPhoto

  /// The photo as it will be sent, to show.
  public var jpeg: Data {
    photo.jpeg
  }
}

/// The photos of one form, in the order they were chosen. They are sent once
/// what they belong to is saved: one that went leaves, and one that did not
/// stays, to send again or take off.
@MainActor
@Observable
public final class PhotoQueue {
  public private(set) var photos: [QueuedPhoto] = []
  public private(set) var isSending = false
  /// Why the latest photo that failed did.
  public private(set) var refusal: PhotoRefusal?
  private let limit: Int
  private let uploads: any PhotoUploads
  private let newKey: @MainActor () -> String
  private let drafts: Drafts
  private let askGate: @MainActor () async -> Void

  /// `limit` is how many it holds. Each is sent through `drafts`, so that a
  /// session that ends loses none. `askGate` asks the app's root what is
  /// unfinished, for a refusal that says something is.
  public init(
    limit: Int, uploads: any PhotoUploads, newKey: @escaping @MainActor () -> String,
    drafts: Drafts, askGate: @escaping @MainActor () async -> Void
  ) {
    self.limit = limit
    self.uploads = uploads
    self.newKey = newKey
    self.drafts = drafts
    self.askGate = askGate
  }

  /// Adds a photo with a key of its own. Over the limit it takes the last one's
  /// place, which is how the one photo of a piece is replaced. While they are
  /// being sent none is added or taken off.
  public func add(_ photo: BlurredPhoto) {
    if isSending {
      return
    }
    photos = photos.prefix(limit - 1) + [QueuedPhoto(id: newKey(), photo: photo)]
    refusal = nil
  }

  public func remove(_ id: String) {
    if isSending {
      return
    }
    photos.removeAll { $0.id == id }
    refusal = nil
  }

  /// Sends them one at a time, in order, and says whether none is left.
  public func send(to target: PhotoTarget) async -> Bool {
    if isSending {
      return false
    }
    isSending = true
    refusal = nil
    for queued in photos {
      guard await send(queued, to: target) else { break }
    }
    isSending = false
    return photos.isEmpty
  }

  /// Whether the next one is worth sending.
  private func send(_ queued: QueuedPhoto, to target: PhotoTarget) async -> Bool {
    do {
      try await drafts.sending {
        try await uploads.send(queued.photo, to: target, key: queued.id)
      }
      photos.removeAll { $0.id == queued.id }
      return true
    } catch let failure as APIFailure {
      let refusal = PhotoRefusal(failure)
      self.refusal = refusal
      if refusal.isUnfinished {
        await askGate()
      }
      return refusal.isThisPhotos
    } catch {
      return false
    }
  }
}
