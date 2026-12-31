import DialedDomain
@testable import DialedPlatform
import Foundation
import Synchronization
import Testing

struct RecentRunsTests {
  private static let logged = [
    RunInterval(start: noonish, duration: RunDuration(seconds: 3600))
  ]

  /// Waits until its task is cancelled, as an answer that never comes does.
  private static func never() async throws {
    try await Task.sleep(for: .seconds(3600))
  }

  @Test func `the server's answer is the runs known`() async {
    let known = RecentRuns { Self.logged } sleep: { _ in try await Self.never() }
    #expect(await known.recent() == Self.logged)
  }

  @Test func `with no signal none are known`() async {
    let known = RecentRuns { throw Failed() } sleep: { _ in try await Self.never() }
    #expect(await known.recent().isEmpty)
  }

  @Test func `an answer that takes too long is not waited for`() async {
    let waited = Mutex<[Duration]>([])
    let known = RecentRuns {
      try await Self.never()
      return Self.logged
    } sleep: { time in
      waited.withLock { $0.append(time) }
    }
    #expect(await known.recent().isEmpty)
    #expect(waited.withLock(\.self) == [.seconds(5)])
  }
}
