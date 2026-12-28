public import DialedDomain

/// Where a Call comes from.
public protocol CallSource: Sendable {
  func call(_ ask: CallAsk) async throws -> CallAnswer
}
