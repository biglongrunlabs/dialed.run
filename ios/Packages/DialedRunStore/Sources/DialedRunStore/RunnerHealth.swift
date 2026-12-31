public import DialedDomain
public import DialedPlatform
public import Foundation

/// Apple Health's permission, for the runner who is signed in. iOS gives it to
/// the app, so once one runner has allowed it, it is allowed for everyone who
/// signs in on that phone. Here each of them is asked, and until they have said
/// yes themselves the answer is that they have not been.
public struct RunnerHealth: HealthAccess {
  private let phone: any HealthAccess
  private let owner: RunOwnerFile
  /// The runners who said yes, by id. It stays when one signs out, so that
  /// nobody is asked twice.
  private let agreed: KeptFile<Set<String>>

  /// `phone` is iOS's own permission. `owner` is the one the run store has.
  public init(_ phone: any HealthAccess, owner: RunOwnerFile, file: URL) {
    self.phone = phone
    self.owner = owner
    agreed = KeptFile(url: file)
  }

  /// Throws `RunsHidden` where nobody is known to be signed in: there is no one
  /// to ask yet.
  public func setup() async throws -> HealthSetup {
    let setup = try await phone.setup()
    guard setup != .unavailable else { return setup }
    let runner = try owner.runner()
    guard setup == .asked else { return setup }
    return try agreed.read()?.contains(runner) == true ? .asked : .notAsked
  }

  /// The runner said yes on the app's own page. Where another did before them,
  /// iOS shows no sheet.
  public func ask() async throws {
    let runner = try owner.runner()
    try await phone.ask()
    try agreed.write((agreed.read() ?? []).union([runner]))
  }
}
