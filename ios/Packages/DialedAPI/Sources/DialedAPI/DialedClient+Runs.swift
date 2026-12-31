public import DialedDomain
public import DialedPlatform
import Foundation

/// Runs from Apple Health (design 379).
extension DialedClient: Outbox, RunSource {
  /// Sends the run at once: there is no queue yet (D-251).
  public func createRun(_ run: HealthRunPayload, id: RunID) async throws -> RunID {
    do {
      let answer = try await answered {
        try await api.healthRun(
          headers: .init(idempotencyKey: id.text), body: .json(.init(sending: run))
        ).created.body.json.data.runId
      }
      guard let saved = RunID(answer) else { throw APIFailure.unreadable(status: 201) }
      return saved
    } catch let APIFailure.refused(problem) {
      switch (problem.code, problem.limit) {
      case (.conflict, _): throw RunRefusal.conflict
      case let (.dailyLimit, limit?): throw RunRefusal.dailyLimit(limit)
      default: throw APIFailure.refused(problem)
      }
    }
  }

  public func run(_ id: RunID) async throws -> ServerRun? {
    do {
      return try await answered {
        let run = try await api.run(path: .init(runId: id.text)).ok.body.json.data
        // Any verdict ends the run's wait, also one this build does not know.
        return ServerRun(
          distance: Distance(metres: run.distanceM), kitID: run.kitId, hasVerdict: run.verdict != nil
        )
      }
    } catch let APIFailure.refused(problem) where problem.code == .notFound {
      return nil
    }
  }

  /// When the runner's own latest runs were, of those with a kit: the feed's
  /// first page has no others.
  public func recentRuns() async throws -> [RunInterval] {
    let page = try await answered { try await api.feed(query: .init()).ok.body.json }
    return page.data.filter(\.own).map { run in
      RunInterval(start: run.startedAt, duration: RunDuration(seconds: run.durationS))
    }
  }
}

private extension Operations.HealthRun.Input.Body.JsonPayload {
  /// Reads the payload's own JSON, so the fields sent are listed once (D-256).
  /// One the contract does not have is refused here.
  init(sending run: HealthRunPayload) throws {
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .iso8601
    self = try decoder.decode(Self.self, from: JSONEncoder().encode(run))
  }
}
