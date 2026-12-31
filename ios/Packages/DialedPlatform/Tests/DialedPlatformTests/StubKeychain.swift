import DialedPlatform
import Foundation
import Synchronization

/// This package's tests cannot link DialedTestSupport, which depends on it.
final class StubKeychain: KeychainStore {
  static let refusal = KeychainError(status: -25308)

  let values = Mutex<[KeychainItem: Data]>([:])
  let writes = Mutex(0)
  /// Whether it refuses everything, as before the phone is first unlocked.
  let isLocked = Mutex(false)
  /// The one that cannot be removed.
  let keeps = Mutex<KeychainItem?>(nil)

  func read(_ item: KeychainItem) throws -> Data? {
    try open()
    return values.withLock { $0[item] }
  }

  func write(_ new: Data, to item: KeychainItem) throws {
    try open()
    values.withLock { $0[item] = new }
    writes.withLock { $0 += 1 }
  }

  func remove(_ item: KeychainItem) throws {
    try open()
    if keeps.withLock({ $0 == item }) {
      throw Self.refusal
    }
    values.withLock { $0[item] = nil }
  }

  private func open() throws {
    if isLocked.withLock({ $0 }) {
      throw Self.refusal
    }
  }
}
