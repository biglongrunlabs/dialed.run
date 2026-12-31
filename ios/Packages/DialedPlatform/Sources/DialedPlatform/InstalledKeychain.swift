public import Foundation
import Synchronization

/// The Keychain as this copy of the app may use it. iOS keeps an app's items
/// when the app is deleted, so on the first start after an install whatever is
/// there is forgotten before anything is read.
///
/// A file in the app's own folder says this copy has started before. iOS
/// deletes it with the app, keeps it through an update, and puts it back with
/// the rest from a backup, so none of those but a new install signs anyone out.
/// A copy from before there was a file looks like a new install, once.
/// Only the app may hold one: an extension has a folder of its own, and would
/// take the app's session for an earlier copy's.
public final class InstalledKeychain: KeychainStore {
  private let keychain: any KeychainStore
  /// The file. What is in it says nothing.
  private let mark: URL
  private let isOurs = Mutex(false)

  public init(_ keychain: any KeychainStore, mark: URL) {
    self.keychain = keychain
    self.mark = mark
  }

  public func read(_ item: KeychainItem) throws -> Data? {
    try forgetEarlierCopy()
    return try keychain.read(item)
  }

  public func write(_ value: Data, to item: KeychainItem) throws {
    try forgetEarlierCopy()
    // Before the item: one kept without the mark would be forgotten at the
    // next start.
    try leaveMark()
    try keychain.write(value, to: item)
  }

  public func remove(_ item: KeychainItem) throws {
    try forgetEarlierCopy()
    try keychain.remove(item)
  }

  /// Throws until it is known whose the items are and an earlier copy's could
  /// be forgotten, so that none of those is ever used.
  private func forgetEarlierCopy() throws {
    try isOurs.withLock { isOurs in
      if isOurs {
        return
      }
      if try !hasMark() {
        for item in KeychainItem.allCases {
          try keychain.remove(item)
        }
        // A full phone may refuse it. Nothing is kept yet, so the next start
        // forgets nothing.
        try? leaveMark()
      }
      isOurs = true
    }
  }

  /// Throws when the phone cannot say, as it may not before it is unlocked. That
  /// is never taken for a new install.
  private func hasMark() throws -> Bool {
    do {
      return try mark.checkResourceIsReachable()
    } catch CocoaError.fileReadNoSuchFile {
      return false
    }
  }

  private func leaveMark() throws {
    if try hasMark() {
      return
    }
    try FileManager.default.createDirectory(
      at: mark.deletingLastPathComponent(), withIntermediateDirectories: true
    )
    // It is looked for before the phone is first unlocked, too.
    try Data().write(to: mark, options: .noFileProtection)
  }
}
