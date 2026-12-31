import Foundation
import Network
import Synchronization

/// Stands between the app and the lane's Worker, and loses one answer: the
/// first to a request holding `words`. The Worker has done what was asked, and
/// the app only sees its connection drop.
final class LostAnswer: Sendable {
  private struct NoPort: Error {}

  /// One connection of the app's, and the Worker's end of it.
  private final class Pair: Sendable {
    let app: NWConnection
    let worker: NWConnection
    let isDoomed = Mutex(false)

    init(app: NWConnection, worker: NWConnection) {
      self.app = app
      self.worker = worker
    }

    func cancel() {
      app.cancel()
      worker.cancel()
    }
  }

  private let words: Data
  private let worker: NWEndpoint
  private let listener: NWListener
  private let queue = DispatchQueue(label: "run.dialed.lost-answer")
  private let isUsed = Mutex(false)

  init(to words: String, from worker: URL) throws {
    guard let host = worker.host(), let port = worker.port.flatMap({ UInt16(exactly: $0) }) else {
      throw NoPort()
    }
    self.words = Data(words.utf8)
    self.worker = .hostPort(host: .init(host), port: .init(integerLiteral: port))
    listener = try NWListener(using: .tcp)
  }

  /// Whether the answer has been lost.
  var isLost: Bool {
    isUsed.withLock(\.self)
  }

  /// Where the app finds the Worker from now on.
  func open() async throws -> URL {
    listener.newConnectionHandler = { [self] in relay($0) }
    let port: UInt16? = try await withCheckedThrowingContinuation { continuation in
      listener.stateUpdateHandler = { [listener] state in
        switch state {
        case .ready: continuation.resume(returning: listener.port?.rawValue)
        case let .failed(error): continuation.resume(throwing: error)
        default: return
        }
        listener.stateUpdateHandler = nil
      }
      listener.start(queue: queue)
    }
    guard let port, let url = URL(string: "http://localhost:\(port)") else { throw NoPort() }
    return url
  }

  func close() {
    listener.cancel()
  }

  private func relay(_ app: NWConnection) {
    let pair = Pair(app: app, worker: NWConnection(to: worker, using: .tcp))
    pair.worker.start(queue: queue)
    app.start(queue: queue)
    passRequests(pair)
    passAnswers(pair)
  }

  private func passRequests(_ pair: Pair) {
    pair.app.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [self] data, _, isEnd, error in
      if let data {
        if data.range(of: words) != nil, isUsed.withLock({ used in defer { used = true }; return !used }) {
          pair.isDoomed.withLock { $0 = true }
        }
        pair.worker.send(content: data, completion: .contentProcessed { _ in })
      }
      if isEnd || error != nil {
        pair.cancel()
      } else {
        passRequests(pair)
      }
    }
  }

  private func passAnswers(_ pair: Pair) {
    pair.worker.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [self] data, _, isEnd, error in
      if pair.isDoomed.withLock(\.self) {
        pair.cancel()
        return
      }
      if let data {
        pair.app.send(content: data, completion: .contentProcessed { _ in })
      }
      if isEnd || error != nil {
        // What was passed on goes out before the end does.
        pair.app.send(content: nil, isComplete: true, completion: .contentProcessed { _ in pair.cancel() })
      } else {
        passAnswers(pair)
      }
    }
  }
}
