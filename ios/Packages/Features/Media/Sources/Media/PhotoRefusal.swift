public import DialedDomain
import DialedAPI

/// Why a photo did not go up, and what can be done about it.
public struct PhotoRefusal: Equatable, Sendable {
  /// Nothing where the app's root says it.
  public let cause: CopyKey?
  /// Whether the same photo could go up now. One the server refused would be
  /// refused again.
  public let canRetry: Bool
  /// Whether it is the photo that is wrong, so that others may still go.
  let isThisPhotos: Bool
  /// Whether there is something the runner must finish first.
  let isUnfinished: Bool

  private init(
    _ cause: CopyKey?, canRetry: Bool = false, isThisPhotos: Bool = false,
    isUnfinished: Bool = false
  ) {
    self.cause = cause
    self.canRetry = canRetry
    self.isThisPhotos = isThisPhotos
    self.isUnfinished = isUnfinished
  }

  init(_ failure: APIFailure) {
    guard case let .refused(problem) = failure else {
      let words: CopyKey =
        failure == .unreachable ? .failure(.connectionDropped) : .photo(.ourEndFailed)
      self.init(words, canRetry: true)
      return
    }
    switch problem.code {
    case .payloadTooLarge:
      self.init(.photo(.tooBig), isThisPhotos: true)
    case .photoTypeUnsupported, .photoUnreadable:
      self.init(.blur(.notPrepared), isThisPhotos: true)
    case .photosBeingChecked:
      self.init(.photo(.beingChecked))
    case .kitPhotosFull:
      self.init(.photo(.kitFull))
    // The day's photos are used up. A limit on requests is over in a minute.
    case .rateLimited where problem.retryAfter ?? .zero > .seconds(60):
      self.init(.photo(.dayLimit))
    case .accountLeaving, .termsNotAccepted:
      self.init(nil, canRetry: true, isUnfinished: true)
    case .authRequired:
      self.init(nil, canRetry: true)
    default:
      self.init(.photo(.ourEndFailed), canRetry: true)
    }
  }
}
