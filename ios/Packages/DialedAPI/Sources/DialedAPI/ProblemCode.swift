/// Why the API refused. `src/lib/contracts/api-v1/problem-table.ts` is the
/// list. This one leaves out the codes of a personal token, which the app does
/// not use, and any it has nothing particular to do about: those, and codes
/// added since this build, read as `other`.
public enum ProblemCode: Hashable, Sendable {
  case invalidRequest
  case authRequired
  case credentialsRefused
  case accountUnavailable
  case termsNotAccepted
  case emailUnconfirmed
  case accountLeaving
  case forbidden
  case notFound
  /// What was sent no longer fits what the server has.
  case conflict
  case methodNotAllowed
  case payloadTooLarge
  case rateLimited
  /// The runner has logged as many Health runs today as a day may have.
  case dailyLimit
  /// A shop link that may not be kept, or read.
  case linkDenied
  /// As many of the runner's photos as may wait are being checked.
  case photosBeingChecked
  case kitPhotosFull
  case photoTypeUnsupported
  case photoUnreadable
  case internalError
  case upstreamUnavailable
  case other(String)

  static let known: [String: ProblemCode] = [
    "INVALID_REQUEST": .invalidRequest,
    "AUTH_REQUIRED": .authRequired,
    "CREDENTIALS_REFUSED": .credentialsRefused,
    "ACCOUNT_UNAVAILABLE": .accountUnavailable,
    "TERMS_NOT_ACCEPTED": .termsNotAccepted,
    "EMAIL_UNCONFIRMED": .emailUnconfirmed,
    "ACCOUNT_LEAVING": .accountLeaving,
    "FORBIDDEN": .forbidden,
    "NOT_FOUND": .notFound,
    "CONFLICT": .conflict,
    "METHOD_NOT_ALLOWED": .methodNotAllowed,
    "PAYLOAD_TOO_LARGE": .payloadTooLarge,
    "RATE_LIMITED": .rateLimited,
    "DAILY_LIMIT": .dailyLimit,
    "LINK_DENIED": .linkDenied,
    "PHOTOS_BEING_CHECKED": .photosBeingChecked,
    "KIT_PHOTOS_FULL": .kitPhotosFull,
    "PHOTO_TYPE_UNSUPPORTED": .photoTypeUnsupported,
    "PHOTO_UNREADABLE": .photoUnreadable,
    "INTERNAL": .internalError,
    "UPSTREAM_UNAVAILABLE": .upstreamUnavailable
  ]

  public init(_ name: String) {
    self = Self.known[name] ?? .other(name)
  }
}
