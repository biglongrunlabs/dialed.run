import DialedAPI
import DialedDesignCore
import DialedDomain
import DialedOutbox
import DialedPlatform
import Foundation
import Media
import Synchronization
import Testing

/// Answers as told, and takes what it was not told to refuse.
private final class ToldPhotos: PhotoRemoval, PhotoUploads {
  struct State {
    var failure: (any Error)?
    var said: [String] = []
    var during: (@Sendable () async -> Void)?
  }

  let state = Mutex(State())

  func send(_: BlurredPhoto, to target: PhotoTarget, key: String) async throws {
    try await say("send \(key) to \(target)")
  }

  func removePhoto(ofPiece id: String, version: String) async throws {
    try await say("remove \(version) of \(id)")
  }

  private func say(_ words: String) async throws {
    let (failure, during) = state.withLock { state in
      state.said.append(words)
      return (state.failure, state.during)
    }
    await during?()
    if let failure {
      throw failure
    }
  }
}

private func refused(_ code: String) -> APIFailure {
  let body = #"{"code":"\#(code)","status":400,"title":"No"}"#
  return APIFailure(status: 400, contentType: "application/problem+json", body: Data(body.utf8))
}

@MainActor
final class PiecePhotoModelTests {
  private let photos = ToldPhotos()
  private var keys = 0
  private var reads = 0
  private var gates = 0

  private var said: [String] {
    photos.state.withLock(\.said)
  }

  private func fail(_ failure: (any Error)?) {
    photos.state.withLock { $0.failure = failure }
  }

  private func model() -> PiecePhotoModel {
    let drafts = Drafts { true }
    let queue = PhotoQueue(
      limit: 1, uploads: photos,
      newKey: { [weak self] in
        self?.keys += 1
        return "K\(self?.keys ?? 0)"
      },
      drafts: drafts, askGate: { [weak self] in self?.gates += 1 }
    )
    return PiecePhotoModel(
      of: "P1", queue: queue, photos: photos, drafts: drafts,
      changed: { [weak self] in self?.reads += 1 }, askGate: { [weak self] in self?.gates += 1 }
    )
  }

  /// Remove was pressed under the photo, and then in the sheet.
  private func removing() async -> PiecePhotoModel {
    let model = model()
    model.isAsking = true
    await model.remove("V1")
    return model
  }

  @Test func `a photo goes up at once, and the piece is read again`() async throws {
    let model = model()
    try await model.use(PhotoLab().blurred(1))
    #expect(said == ["send K1 to piece(id: \"P1\")"])
    #expect(model.queue.photos.isEmpty)
    #expect(reads == 1)
  }

  @Test func `one that did not go is sent again under its key`() async throws {
    fail(APIFailure.unreachable)
    let model = model()
    try await model.use(PhotoLab().blurred(1))
    #expect(model.queue.photos.count == 1)
    #expect(model.queue.refusal?.canPickAnother == true)
    #expect(reads == 0)
    fail(nil)
    await model.send()
    #expect(Set(said).count == 1)
    #expect(said.count == 2)
    #expect(reads == 1)
  }

  @Test func `leaving asks what is true of the photo`() async throws {
    let model = model()
    #expect(model.closeQuestion == nil)
    let asked = Mutex<CloseQuestion?>(nil)
    photos.state.withLock { state in
      state.during = {
        let question = await model.closeQuestion
        asked.withLock { $0 = question }
      }
    }
    fail(refused("PHOTO_UNREADABLE"))
    try await model.use(PhotoLab().blurred(1))
    #expect(asked.withLock { $0 }?.text == "This may already be saved. Close anyway?")
    #expect(model.closeQuestion?.text == "Discard this photo?")
    model.leave()
    #expect(model.closeQuestion == nil)
  }

  @Test func `going on without it leaves the piece as it was`() async throws {
    fail(APIFailure.unreachable)
    let model = model()
    try await model.use(PhotoLab().blurred(1))
    model.leave()
    #expect(model.queue.photos.isEmpty)
    #expect(model.queue.refusal == nil)
    #expect(reads == 0)
  }

  @Test(arguments: [
    ("PAYLOAD_TOO_LARGE", true), ("PHOTO_UNREADABLE", true), ("PHOTOS_BEING_CHECKED", false)
  ])
  func `another photo is offered only where it could go`(code: String, helps: Bool) async throws {
    fail(refused(code))
    let model = model()
    try await model.use(PhotoLab().blurred(1))
    #expect(model.queue.refusal?.canRetry == false)
    #expect(model.queue.refusal?.canPickAnother == helps)
  }

  @Test func `the photo that was on screen is removed`() async {
    let model = await removing()
    #expect(said == ["remove V1 of P1"])
    #expect(!model.isAsking)
    #expect(!model.removing.isSending)
    #expect(reads == 1)
  }

  @Test func `a second press sends nothing`() async {
    let model = model()
    photos.state.withLock { $0.during = { await model.remove("V1") } }
    await model.remove("V1")
    #expect(said.count == 1)
  }

  @Test(arguments: [
    (APIFailure.unreachable, "Your connection dropped."),
    (.unreadable(status: 502), "Our end failed.")
  ])
  func `one that stayed on says why, in the sheet`(failure: APIFailure, words: String) async {
    fail(failure)
    let model = await removing()
    #expect(model.isAsking)
    #expect(model.removing.failure?.cause == words)
    #expect(reads == 0)
  }

  @Test(arguments: ["CONFLICT", "NOT_FOUND"])
  func `another photo, or no piece, is its page's to show`(code: String) async {
    fail(refused(code))
    let model = await removing()
    #expect(!model.isAsking)
    #expect(model.removing.failure == nil)
    #expect(reads == 1)
  }

  @Test func `an unfinished account is the root's to answer`() async {
    fail(refused("TERMS_NOT_ACCEPTED"))
    let model = await removing()
    #expect(!model.isAsking)
    #expect(gates == 1)
    #expect(reads == 0)
  }

  @Test func `a page that went away says nothing failed`() async {
    fail(CancellationError())
    let model = await removing()
    #expect(model.removing.failure == nil)
    #expect(!model.removing.isSending)
    #expect(reads == 0)
  }
}
