#if DEBUG
  import DialedDomain
  import Foundation
  import Log
  import Synchronization

  /// A run to log with no Health and no store behind it.
  final class PretendRun: RunBeingLogged {
    private struct Progress {
      var id: String?
      var kitID: String?
    }

    private let progress: Mutex<Progress>

    init(id: String?, kitID: String? = nil) {
      progress = Mutex(Progress(id: id, kitID: kitID))
    }

    func open() async -> RunToLog? {
      let now = progress.withLock(\.self)
      return RunToLog(
        day: RunDay(
          startedAt: Date(timeIntervalSince1970: 1_788_001_440), observedZone: "America/Chicago",
          runnerZone: nil
        ),
        duration: RunDuration(seconds: 2892), id: now.id, kitID: now.kitID
      )
    }

    func send(_: Distance) async -> String? {
      progress.withLock { progress in
        let id = progress.id ?? "R1"
        progress.id = id
        return id
      }
    }

    func attached(kitID: String) async {
      progress.withLock { $0.kitID = kitID }
    }

    func savedVerdict() async {}
  }
#endif
