import DialedAPI
import DialedDesignCore
import DialedDomain
import DialedOutbox
import DialedPlatform
import Foundation
@testable import Media
import Synchronization
import Testing

/// Answers each try as told, in order, and then takes everything.
private final class ToldUploads: PhotoUploads {
  struct State {
    var answers: [(any Error)?] = []
    var sent: [String] = []
    var targets: [PhotoTarget] = []
    var during: (@Sendable () async -> Void)?
  }

  let state = Mutex(State())

  func send(_ photo: BlurredPhoto, to target: PhotoTarget, key: String) async throws {
    await state.withLock(\.during)?()
    let failure: (any Error)? = state.withLock { state in
      state.sent.append("\(key):\(photo.covered)")
      state.targets.append(target)
      return state.answers.isEmpty ? nil : state.answers.removeFirst()
    }
    if let failure {
      throw failure
    }
  }
}

@MainActor
final class PhotoQueueTests {
  private let uploads = ToldUploads()
  private var keys = 0
  private var gates = 0
  /// What happens when the server says the session is over, before the form
  /// asks whether anyone is signed in.
  private var lapsed: @MainActor (Drafts) -> Void = { _ in }
  private lazy var drafts: Drafts = .init { [weak self] in
    self?.lapse()
    return false
  }

  private func lapse() {
    lapsed(drafts)
  }

  private func make(limit: Int = 4) -> PhotoQueue {
    PhotoQueue(
      limit: limit, uploads: uploads,
      newKey: { [weak self] in
        self?.keys += 1
        return "K\(self?.keys ?? 0)"
      },
      drafts: drafts, askGate: { [weak self] in self?.gates += 1 }
    )
  }

  /// A queue of photos told apart by how many places are covered.
  private func filled(_ count: Int, limit: Int = 4) async throws -> PhotoQueue {
    let queue = make(limit: limit)
    for spots in 1 ... count {
      try await queue.add(PhotoLab().blurred(spots))
    }
    return queue
  }

  private func answer(_ failures: (any Error)?...) {
    uploads.state.withLock { $0.answers = failures }
  }

  private var sent: [String] {
    uploads.state.withLock(\.sent)
  }

  @Test func `they go one by one, in order, and leave`() async throws {
    let queue = try await filled(3)
    #expect(await queue.send(to: .kit(id: "E1")))
    #expect(sent == ["K1:1", "K2:2", "K3:3"])
    #expect(uploads.state.withLock(\.targets) == [.kit(id: "E1"), .kit(id: "E1"), .kit(id: "E1")])
    #expect(queue.photos.isEmpty)
    #expect(queue.refusal == nil)
  }

  @Test func `with none there is nothing to wait for`() async {
    #expect(await make().send(to: .piece(id: "P1")))
    #expect(sent.isEmpty)
  }

  @Test func `over the limit a photo takes the last one's place, with a key of its own`() async throws {
    let one = try await filled(2, limit: 1)
    #expect(one.photos.map(\.id) == ["K2"])
    #expect(one.photos.map(\.photo.covered) == [2])
    #expect(one.photos.map(\.jpeg) == [PhotoLab.start + Data(count: 2)], "the form shows what is sent")
    let kit = try await filled(3, limit: 2)
    #expect(kit.photos.map(\.photo.covered) == [1, 3])
  }

  @Test func `one the server will not have stays, and the others go`() async throws {
    let queue = try await filled(3)
    answer(nil, refused("PHOTO_UNREADABLE"), nil)
    #expect(await !queue.send(to: .kit(id: "E1")))
    #expect(sent == ["K1:1", "K2:2", "K3:3"])
    #expect(queue.photos.map(\.id) == ["K2"])
    #expect(queue.refusal?.cause?.text == "This photo couldn't be prepared. Pick another photo.")
    #expect(queue.refusal?.canRetry == false)
    queue.remove("K2")
    #expect(queue.photos.isEmpty)
    #expect(queue.refusal == nil)
  }

  @Test func `with no signal it stops, and sends the same keys again`() async throws {
    let queue = try await filled(3)
    answer(nil, APIFailure.unreachable)
    #expect(await !queue.send(to: .kit(id: "E1")))
    #expect(queue.photos.map(\.id) == ["K2", "K3"])
    #expect(queue.refusal?.cause?.text == "Your connection dropped.")
    #expect(queue.refusal?.canRetry == true)
    #expect(!queue.isSending)

    #expect(await queue.send(to: .kit(id: "E1")))
    #expect(sent == ["K1:1", "K2:2", "K2:2", "K3:3"])
    #expect(queue.refusal == nil)
  }

  @Test func `another photo clears why the last one failed`() async throws {
    let queue = try await filled(1, limit: 1)
    answer(refused("PAYLOAD_TOO_LARGE"))
    _ = await queue.send(to: .piece(id: "P1"))
    #expect(queue.refusal != nil)
    try await queue.add(PhotoLab().blurred())
    #expect(queue.refusal == nil)
    #expect(queue.photos.map(\.id) == ["K2"])
  }

  @Test func `a second press sends nothing`() async throws {
    let queue = try await filled(1)
    let again = Mutex<[Bool]>([])
    uploads.state.withLock {
      $0.during = { @MainActor in
        #expect(queue.isSending)
        let sent = await queue.send(to: .kit(id: "E1"))
        again.withLock { $0.append(sent) }
      }
    }
    #expect(await queue.send(to: .kit(id: "E1")))
    #expect(again.withLock(\.self) == [false])
    #expect(sent == ["K1:1"])
  }

  @Test func `none is added or taken off while they are being sent`() async throws {
    let queue = try await filled(2)
    let late = try await PhotoLab().blurred(3)
    uploads.state.withLock {
      $0.during = { @MainActor in
        queue.remove("K2")
        queue.add(late)
        #expect(queue.photos.allSatisfy { ["K1", "K2"].contains($0.id) })
        #expect(queue.photos.last?.id == "K2")
      }
    }
    #expect(await queue.send(to: .kit(id: "E1")))
    #expect(sent == ["K1:1", "K2:2"])
    #expect(queue.photos.isEmpty)
  }

  @Test func `one sent as the session ends is sent again with its key`() async throws {
    let queue = try await filled(2)
    answer(refused("AUTH_REQUIRED"))
    lapsed = { $0.loggedInAgain() }
    #expect(await queue.send(to: .piece(id: "P1")))
    #expect(sent == ["K1:1", "K1:1", "K2:2"])
    #expect(queue.photos.isEmpty && queue.refusal == nil)
  }

  @Test func `signing out instead sends none, and says nothing here`() async throws {
    let queue = try await filled(2)
    answer(refused("AUTH_REQUIRED"))
    lapsed = { $0.abandon() }
    #expect(await !queue.send(to: .piece(id: "P1")))
    #expect(sent == ["K1:1"])
    #expect(queue.refusal == nil && !queue.isSending)
  }

  @Test func `one sent as the sign-in changes is sent again with its key`() async throws {
    let queue = try await filled(2)
    answer(SignInChanged())
    lapsed = { $0.loggedInAgain() }
    #expect(await queue.send(to: .piece(id: "P1")))
    #expect(sent == ["K1:1", "K1:1", "K2:2"])
    #expect(queue.photos.isEmpty && queue.refusal == nil)
  }

  @Test func `sent along with a piece, a changed sign-in is for the whole of it`() async throws {
    let queue = try await filled(2)
    answer(nil, SignInChanged())
    await #expect(throws: SignInChanged()) { try await queue.sendAlong(to: .piece(id: "P1")) }
    #expect(sent == ["K1:1", "K2:2"])
    #expect(queue.photos.map(\.id) == ["K2"])
    #expect(queue.refusal == nil && !queue.isSending)
  }

  @Test func `sent along with a piece, the session's end is for the whole of it`() async throws {
    let queue = try await filled(2)
    answer(nil, refused("AUTH_REQUIRED"))
    await #expect(throws: APIFailure.self) { try await queue.sendAlong(to: .piece(id: "P1")) }
    #expect(queue.photos.map(\.id) == ["K2"])
    #expect(queue.refusal == nil && !queue.isSending)
    #expect(try await queue.sendAlong(to: .piece(id: "P1")))
    #expect(sent == ["K1:1", "K2:2", "K2:2"])
  }

  @Test(arguments: [false, true])
  func `signing out while one is on its way sends no other`(isAlong: Bool) async throws {
    let queue = try await filled(3)
    let drafts = drafts
    uploads.state.withLock { $0.during = { await drafts.abandon() } }
    if isAlong {
      await #expect(throws: CancellationError.self) {
        try await queue.sendAlong(to: .piece(id: "P1"))
      }
    } else {
      #expect(await !queue.send(to: .kit(id: "E1")))
    }
    #expect(sent == ["K1:1"])
    #expect(queue.photos.map(\.id) == ["K2", "K3"])
    #expect(queue.refusal == nil && !queue.isSending)
  }

  @Test func `one called off stays, with nothing said`() async throws {
    let queue = try await filled(2)
    answer(CancellationError())
    #expect(await !queue.send(to: .kit(id: "E1")))
    #expect(sent == ["K1:1"])
    #expect(queue.photos.count == 2)
    #expect(queue.refusal == nil)
  }

  @Test(arguments: [("TERMS_NOT_ACCEPTED", 1), ("ACCOUNT_LEAVING", 1)])
  func `what the root answers has no words here`(code: String, asked: Int) async throws {
    let queue = try await filled(2)
    answer(refused(code))
    #expect(await !queue.send(to: .kit(id: "E1")))
    #expect(sent == ["K1:1"])
    #expect(queue.refusal != nil)
    #expect(queue.refusal?.cause == nil)
    #expect(queue.refusal?.canRetry == true)
    #expect(gates == asked)
  }

  @Test(arguments: [
    (refused("PAYLOAD_TOO_LARGE"), "That photo is over 10 MB. Pick a smaller one.", false, true),
    (
      refused("PHOTO_TYPE_UNSUPPORTED"), "This photo couldn't be prepared. Pick another photo.",
      false, true
    ),
    (
      refused("PHOTOS_BEING_CHECKED"),
      "Your last 10 photos are still being checked. You can add more once they're through.", false,
      false
    ),
    (refused("KIT_PHOTOS_FULL"), "This kit already has 4 photos, the most it can hold.", false, false),
    (
      refused("RATE_LIMITED", retryAfter: "61"),
      "That's 50 photos today. You can add more tomorrow.", false, false
    ),
    (refused("RATE_LIMITED", retryAfter: "60"), "Our end failed.", true, false),
    (refused("RATE_LIMITED"), "Our end failed.", true, false),
    (refused("INTERNAL"), "Our end failed.", true, false),
    (APIFailure.unreadable(status: 502), "Our end failed.", true, false)
  ])
  func `each refusal says what to do`(
    failure: APIFailure, sentence: String, canRetry: Bool, isThisPhotos: Bool
  ) {
    let refusal = PhotoRefusal(failure)
    #expect(refusal.cause?.text == sentence)
    #expect(refusal.canRetry == canRetry)
    #expect(refusal.isThisPhotos == isThisPhotos)
    #expect(!refusal.isUnfinished)
  }
}

extension PhotoQueueTests {
  @Test func `what a kit's screen says counts the photos still here`() async throws {
    let queue = try await filled(3)
    #expect(queue.kitMessage == nil)
    answer(nil, APIFailure.unreachable)
    #expect(await !queue.send(to: .kit(id: "E1")))
    #expect(queue.kitMessage == """
    2 photos didn't upload. Your kit is attached — press Next to try again, or remove them to go on.
    """)
    queue.remove("K2")
    #expect(queue.kitMessage == """
    The photo didn't upload. Your kit is attached — press Next to try again, or remove the photo to go on.
    """)
    queue.remove("K3")
    #expect(queue.kitMessage == nil)
  }

  @Test func `what a kit's screen says of a refusal is why, and how to go on`() async throws {
    let queue = try await filled(1)
    answer(refused("PAYLOAD_TOO_LARGE"))
    _ = await queue.send(to: .kit(id: "E1"))
    #expect(queue.kitMessage == """
    That photo is over 10 MB. Pick a smaller one. Your kit is attached. To go on, remove any photo \
    still here and press Next.
    """)
  }

  @Test func `what the app's root says is not said on a kit's screen too`() async throws {
    let queue = try await filled(1)
    answer(refused("TERMS_NOT_ACCEPTED"))
    _ = await queue.send(to: .kit(id: "E1"))
    #expect(queue.kitMessage == CopyKey.photo(.kitWithoutOne).text)
  }
}

extension PhotoQueueTests {
  @Test func `photos that are on the kit already count`() async throws {
    let queue = try await filled(4)
    answer(nil, nil, nil, APIFailure.unreachable)
    #expect(await !queue.send(to: .kit(id: "E1")))
    #expect(queue.sent == 3)
    // There is room for the one that did not go, or for another in its place.
    try await queue.add(PhotoLab().blurred())
    #expect(queue.photos.map(\.id) == ["K5"])
    #expect(await queue.send(to: .kit(id: "E1")))
    #expect(queue.sent == 4)
    try await queue.add(PhotoLab().blurred())
    #expect(queue.photos.isEmpty)
  }

  @Test func `a piece's photo is replaced also once it went`() async throws {
    let queue = try await filled(1, limit: 1)
    #expect(await queue.send(to: .piece(id: "P1")))
    #expect(queue.sent == 0)
    try await queue.add(PhotoLab().blurred())
    #expect(queue.photos.map(\.id) == ["K2"])
  }

  @Test func `discarded while one is on its way, the others stay`() async throws {
    let queue = try await filled(3)
    uploads.state.withLock { $0.during = { await queue.discard() } }
    #expect(await !queue.send(to: .kit(id: "E1")))
    #expect(sent == ["K1:1"])
    #expect(queue.photos.map(\.id) == ["K2", "K3"])
    #expect(queue.refusal == nil && !queue.isSending)
  }
}
