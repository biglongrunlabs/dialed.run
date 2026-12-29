public import DialedDomain

/// What logging a run asks the server.
public protocol LogService: Sendable {
  func kitOptions(for runID: String) async throws -> KitOptions
  func suggestedKit(for runID: String) async throws -> SuggestedKit?
  func attachKit(_ kit: KitToSend, to runID: String, key: String) async throws -> String
  /// `revision` is the one the kit was read at.
  func changeKit(_ id: String, to kit: KitToSend, revision: Int) async throws
  func kit(_ id: String) async throws -> Kit
  func submitVerdict(_ verdict: VerdictToSend, on kitID: String) async throws
  func record(of kitID: String, in band: Band) async throws -> BandRecord
  func verdicts(in band: Band, except kitID: String) async throws -> [Verdict: Int]
  func wear(of pieceID: String, in band: Band) async throws -> BandWear
  func countsInTotals() async throws -> Bool
  func units() async throws -> Units
  func account() async throws -> Account
}
