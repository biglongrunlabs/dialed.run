import Observation

/// Reads one at a time. What is asked for while one is on its way is read after
/// it, because that one may have begun before what changed.
@MainActor
@Observable
final class ReadTurns {
  private(set) var isReading = false
  /// Something was asked for, and no read has begun since.
  private(set) var isOwed = false
  @ObservationIgnored private var waiting: [CheckedContinuation<Void, Never>] = []

  /// The next visit reads, however new what is shown is.
  func owe() {
    isOwed = true
  }

  /// `work` says whether it came to an end. One that was called off is still
  /// owed. Those who ask at the same time share one read.
  func read(_ work: () async -> Bool) async {
    isOwed = true
    await idle()
    guard isOwed else { return }
    isOwed = false
    isReading = true
    if await !work() {
      isOwed = true
    }
    isReading = false
    let next = waiting
    waiting = []
    next.forEach { $0.resume() }
  }

  /// Waits for a read that is on its way. True when that one was enough.
  func wasRead() async -> Bool {
    guard isReading else { return false }
    await idle()
    return !isOwed
  }

  private func idle() async {
    while isReading {
      await withCheckedContinuation { waiting.append($0) }
    }
  }
}
