public import DialedDomain

/// The run a kit is put on, wherever it came from. `StoredRun` is the app's.
public protocol RunBeingLogged: Sendable {
  /// Sends the run, if it has a distance and has not been sent, and says how
  /// far it has got. It is asked again after a failure. Answers nothing for a
  /// run with nothing left to log, as when its verdict was given on the web.
  func open() async throws -> RunToLog?
  /// Sends a run that had no distance, and answers its id on the server, or
  /// nothing when there is nothing left to log.
  func send(_ distance: Distance) async throws -> String?
  /// The run has a kit, so it opens at the verdict from now on.
  func attached(kitID: String) async
  /// The run has a verdict, so there is nothing left to log.
  func savedVerdict() async
}

/// A run, and how far it has got.
public struct RunToLog: Equatable, Sendable {
  public let day: RunDay
  public let duration: RunDuration
  /// The server's id. None while the run has no distance.
  public let id: String?
  public let kitID: String?

  public init(day: RunDay, duration: RunDuration, id: String?, kitID: String?) {
    self.day = day
    self.duration = duration
    self.id = id
    self.kitID = kitID
  }
}
