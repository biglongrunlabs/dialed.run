public import DialedDomain

/// The server's part of one shared run.
public protocol EntrySource: Sendable {
  func entry(_ id: String) async throws -> Entry
  func units() async throws -> Units
}
