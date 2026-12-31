import DialedRunStore
import Synchronization
import Testing

struct RunOwnersTests {
  enum News: String, CaseIterable, Sendable {
    case signedIn = "signed in as dana"
    case hide
    case forgetAll = "forget all"

    func tell(_ owners: RunOwners) async throws {
      switch self {
      case .signedIn: try await owners.signedIn(as: "dana")
      case .hide: try await owners.hide()
      case .forgetAll: try await owners.forgetAll()
      }
    }
  }

  private let first = Told()
  private let second = Told()
  private let signIns = Counted()

  private var owners: RunOwners {
    RunOwners([first, second]) { [signIns] in signIns.add() }
  }

  @Test(arguments: News.allCases)
  func `each is told`(news: News) async throws {
    try await news.tell(owners)
    #expect(await first.heard == [news.rawValue])
    #expect(await second.heard == [news.rawValue])
    #expect(signIns.count == (news == .signedIn ? 1 : 0))
  }

  @Test(arguments: News.allCases)
  func `one that fails keeps nothing from the next, and is still heard of`(news: News) async {
    await first.fail(with: .first)
    await #expect(throws: Refusal.first) { try await news.tell(owners) }
    #expect(await second.heard == [news.rawValue])
    #expect(signIns.count == 0)
  }

  @Test func `the last one's failure is thrown too`() async {
    await second.fail(with: .second)
    await #expect(throws: Refusal.second) { try await owners.hide() }
  }

  @Test func `of two failures the first is thrown`() async {
    await first.fail(with: .first)
    await second.fail(with: .second)
    await #expect(throws: Refusal.first) { try await owners.forgetAll() }
  }
}

private enum Refusal: Error {
  case first
  case second
}

private final class Counted: Sendable {
  private let times = Mutex(0)

  var count: Int {
    times.withLock(\.self)
  }

  func add() {
    times.withLock { $0 += 1 }
  }
}

private actor Told: RunOwnership {
  private(set) var heard: [String] = []
  private var refusal: Refusal?

  func fail(with refusal: Refusal) {
    self.refusal = refusal
  }

  func signedIn(as runner: String) async throws {
    try hear("signed in as \(runner)")
  }

  func hide() async throws {
    try hear("hide")
  }

  func forgetAll() async throws {
    try hear("forget all")
  }

  private func hear(_ news: String) throws {
    heard.append(news)
    if let refusal {
      throw refusal
    }
  }
}
