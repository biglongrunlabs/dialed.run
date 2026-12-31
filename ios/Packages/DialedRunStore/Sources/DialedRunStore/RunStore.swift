public import DialedDomain
public import Foundation

/// The signed-in runner's runs that are ready to log. A run is named by its
/// workout's id. Everything throws `RunsHidden` while nobody is known to be
/// signed in.
public protocol RunStore: Sendable {
  /// The latest first.
  func runs() async throws -> [LoggableRun]

  /// Asks the server about the runs already sent, since one can get its kit
  /// or its verdict on the web. Call it when the app comes to the front.
  func refresh() async throws

  /// The run the runner opened, as it stands now; or nothing when it has
  /// nothing left to log.
  func open(_ workout: UUID) async throws -> LoggableRun?

  /// Sends the run, once, however often it is called. `distance` is what the
  /// runner typed for a run Health had none for. It is kept only once it is
  /// sent, so one typed wrong is never sent later. Answers nothing when the run
  /// turns out to have a verdict already. Throws `NotSendable`, or what the
  /// `Outbox` throws. After `RunRefusal.conflict` the run is gone from the
  /// list: the server will never take it, and does not say why. After any
  /// other error it stays, and can be sent again. After
  /// `RunRefusal.dailyLimit` it stays past the 12 hours too. One opened before
  /// they ended can still be sent after them.
  func send(_ workout: UUID, distance: Distance?) async throws -> LoggableRun?

  /// The runner attached a kit, so the run opens at its verdict from now on.
  func attached(kit: String, to workout: UUID) async throws

  /// The runner's verdict is saved, so the run leaves the list.
  func savedVerdict(on workout: UUID) async throws
}

/// Why a run was not sent.
public enum NotSendable: Error {
  case noDistance
  /// It is not in the list, nor was it a short while ago.
  case notWaiting
}
