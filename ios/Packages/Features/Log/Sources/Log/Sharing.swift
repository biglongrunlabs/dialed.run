public import DialedDomain
import DialedAPI

/// What the server says of the runner that decides who can see a run.
struct Sharing: Equatable, Sendable {
  /// A runner whose email is not confirmed can share nothing.
  enum Email {
    /// The account could not be read yet.
    case unknown
    case confirmed
    case unconfirmed

    init(isConfirmed: Bool) {
      self = isConfirmed ? .confirmed : .unconfirmed
    }
  }

  var email = Email.unknown
  var totals = TotalsSetting.unknown

  /// The choice is offered until the server is known to refuse it.
  var canShare: Bool {
    email != .unconfirmed
  }

  /// As it is on the server now. What could not be read stays as it was.
  func latest(from service: any LogService) async -> Sharing {
    async let account = try? service.account()
    async let isCounted = try? service.countsInTotals()
    return await Sharing(
      email: account.map { Email(isConfirmed: $0.isEmailConfirmed) } ?? email,
      totals: isCounted.map(TotalsSetting.init(isCounted:)) ?? totals
    )
  }
}

/// A screen that has "Who sees this run" on it: the kit's and the verdict's.
@MainActor
public protocol ChoosesAudience: AnyObject {
  var audience: WritableAudience { get }
  /// A runner whose email is not confirmed can share nothing.
  var canShare: Bool { get }
  var totals: TotalsSetting { get }
  var page: WebPage? { get set }
  /// Picking one asks a runner whose email is not confirmed to confirm it.
  func share(with audience: WritableAudience)
}

public extension ChoosesAudience {
  func confirmEmail() {
    page = .confirmEmail
  }

  func changeCounting() {
    page = .countInTotals
  }
}

/// Whether the runner's private runs are counted in the guides.
public enum TotalsSetting: Sendable {
  /// It could not be read.
  case unknown
  case counted
  case leftOut

  init(isCounted: Bool) {
    self = isCounted ? .counted : .leftOut
  }
}
