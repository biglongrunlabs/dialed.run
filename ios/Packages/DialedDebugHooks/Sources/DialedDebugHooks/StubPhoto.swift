#if DEBUG
  import CoreGraphics
  import DialedAPI
  import DialedDomain
  import DialedOutbox
  import DialedPlatform
  import DialedTestSupport
  import Synchronization
  import UIKit

  /// The camera a test asked for with `-FakeCamera`.
  struct StubCamera: Camera {
    enum Fixture: Equatable {
      case fake(CameraFixture)
      /// It takes a photo too large to prepare.
      case unreadable

      init?(_ name: String) {
        if name == "unreadable" {
          self = .unreadable
        } else if let fixture = CameraFixture(rawValue: name) {
          self = .fake(fixture)
        } else {
          return nil
        }
      }
    }

    let fixture: Fixture

    var isPresent: Bool {
      switch fixture {
      case let .fake(fixture): FakeCamera(fixture).isPresent
      case .unreadable: true
      }
    }

    func takePhoto() async -> CameraAnswer {
      switch fixture {
      case let .fake(fixture): await FakeCamera(fixture).takePhoto()
      case .unreadable: Self.tooLarge.map { .taken(OriginalPhoto(pixels: $0)) } ?? .closed
      }
    }

    @MainActor private static var tooLarge: CGImage? {
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1
      let size = CGSize(width: PhotoLimits.longEdge + 1, height: 1)
      return UIGraphicsImageRenderer(size: size, format: format).image { _ in }.cgImage
    }
  }

  /// What a test said there is to find with `-FakeFaces`.
  enum StubFaces: String, FaceDetector {
    /// One face, a little above the middle of the camera's test card.
    case one
    case none
    case unavailable

    private struct Unavailable: Error {}

    func faces(in _: CGImage, on _: PhotoRegion) async throws -> [PhotoRegion] {
      switch self {
      case .one: [PhotoRegion(left: 90, top: 80, width: 60, height: 60)]
      case .none: []
      case .unavailable: throw Unavailable()
      }
    }
  }

  /// Sends every photo, and loses the answer to the first, as a connection that
  /// drops after the server has it.
  final class LostAnswer: PhotoUploads {
    private let uploads: any PhotoUploads
    private let hasLostOne = Mutex(false)

    init(uploads: any PhotoUploads) {
      self.uploads = uploads
    }

    func send(_ photo: BlurredPhoto, to target: PhotoTarget, key: String) async throws {
      try await uploads.send(photo, to: target, key: key)
      let isFirst = hasLostOne.withLock { lost in
        defer { lost = true }
        return !lost
      }
      if isFirst {
        throw APIFailure.unreachable
      }
    }
  }

  extension StubServices {
    func removePhoto(ofPiece _: String, version: String) async throws {
      guard scenario == .photoReplaced else { return }
      _ = removals.add()
      if version == "1" {
        throw refusal("CONFLICT")
      }
    }

    /// The jacket once its photo was removed: with the newer one, which has been
    /// checked, and then with none.
    var changedPiece: ClosetPiece? {
      switch removals.count {
      case 0: nil
      case 1: StubScenario.jacket(photo: .init(version: "2", isChecking: false))
      default: StubScenario.jacket(photo: nil)
      }
    }

    func send(_: BlurredPhoto, to _: PhotoTarget, key _: String) async throws {
      let isFirst = sends.add() == 1
      switch scenario {
      case .photoSessionEnds where isFirst: throw try await sessionOver()
      case .logPhotoNewTerms, .logPhotoOffline, .photoOffline: throw APIFailure.unreachable
      case .logPhotoOfflineLate:
        try await Task.sleep(for: .seconds(8))
        throw APIFailure.unreachable
      case .logPhotoTooBig: throw refusal("PAYLOAD_TOO_LARGE")
      case .photoDayLimit: throw refusal("RATE_LIMITED", retryAfter: "7200")
      case .photoSending: try await Task.sleep(for: .seconds(600))
      default: break
      }
    }
  }
#endif
