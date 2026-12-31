import DialedAdapters
import DialedPlatform
import Foundation
import Testing

/// The device's Keychain does what the protocol says (PLAT-13). Hosted, since
/// only an app with its entitlements has one. One at a time: there is one.
@Suite(.serialized)
struct SystemKeychainTests {
  @Test func `an item is written, replaced, read back and removed`() throws {
    let keychain = SystemKeychain()
    try keychain.remove(.session)
    #expect(try keychain.read(.session) == nil)
    try keychain.write(Data("first".utf8), to: .session)
    try keychain.write(Data("second".utf8), to: .session)
    #expect(try keychain.read(.session) == Data("second".utf8))
    try keychain.remove(.session)
    #expect(try keychain.read(.session) == nil)
  }

  @Test func `the first start after an install forgets what is really there`() throws {
    let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: folder) }
    let mark = folder.appending(path: "installed")
    let device = SystemKeychain()
    for item in KeychainItem.allCases {
      try device.write(Data("earlier".utf8), to: item)
    }
    #expect(try InstalledKeychain(device, mark: mark).read(.session) == nil)
    for item in KeychainItem.allCases {
      #expect(try device.read(item) == nil)
    }
    try InstalledKeychain(device, mark: mark).write(Data("kept".utf8), to: .session)
    #expect(try InstalledKeychain(device, mark: mark).read(.session) == Data("kept".utf8))
    try device.remove(.session)
  }
}
