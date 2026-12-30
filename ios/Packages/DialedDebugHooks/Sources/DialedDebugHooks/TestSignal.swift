#if DEBUG
  import Foundation

  /// What a stubbed app and its screen test tell each other, so that neither
  /// has to guess how long the other takes. The names are also in
  /// `UITests/Support/StubSignals.swift`: a test waits in vain for one that differs.
  enum TestSignal {
    /// The feed was read from its top, whatever the answer was. A read that must
    /// change nothing on screen has no other sign.
    static func feedWasRead() {
      CFNotificationCenterPostNotification(
        CFNotificationCenterGetDarwinNotifyCenter(),
        CFNotificationName("run.dialed.stub.feed-read" as CFString), nil, nil, true
      )
    }
  }

  /// What a test tells the app: a file it leaves in a folder of the simulator's
  /// that both can see.
  enum TestOrder: String {
    /// A page has waited for so long that the runner is told.
    case websiteIsLate = "website-is-late"
    /// What the last runner left in the browser sheet is gone.
    case websiteIsClear = "website-is-clear"

    /// Returns once the test gives this order, after the call. An order that an
    /// earlier test left is not this one's.
    func wait() async throws {
      guard let folder = ProcessInfo.processInfo.environment["SIMULATOR_SHARED_RESOURCES_DIRECTORY"]
      else { return try await Task.sleep(for: .seconds(3600)) }
      let file = URL(filePath: folder).appending(path: "dialed-stub-\(rawValue)")
      try? FileManager.default.removeItem(at: file)
      while !FileManager.default.fileExists(atPath: file.path) {
        try await Task.sleep(for: .milliseconds(100))
      }
    }
  }
#endif
