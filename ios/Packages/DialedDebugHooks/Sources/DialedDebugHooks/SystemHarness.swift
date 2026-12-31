#if DEBUG
  import DialedAdapters
  import DialedDomain
  import DialedPlatform
  import HealthKit
  import SwiftUI

  /// What `DIALED_STUB_SCENARIO=system.<name>` shows: the app's own adapters
  /// against iOS, for the harness's journeys.
  enum SystemHarness: String {
    case health
    case notifications

    init?(scenario: String) {
      let prefix = "system."
      guard scenario.hasPrefix(prefix) else { return nil }
      self.init(rawValue: String(scenario.dropFirst(prefix.count)))
    }
  }

  /// Reads back the workouts `DIALED_SEED_HEALTH` saves, as the app would: from
  /// the place it had reached before they were there. Each step has a button,
  /// because Apple's sheet never appears when it is asked for while another is
  /// still closing.
  struct HealthHarness: View {
    let seed: HealthSeed?
    @State private var line = "not asked"
    @State private var place = WorkoutAnchor.startingNow
    private let store = HKHealthStore()

    var body: some View {
      VStack(spacing: 24) {
        Text(verbatim: line).font(.body).accessibilityIdentifier("harness.health")
        HarnessButton(name: "read") { line = await answer(askToRead) }
        HarnessButton(name: "save") { line = await answer(saveAndReadBack) }
      }
    }

    private func answer(_ step: () async throws -> String) async -> String {
      do {
        return try await step()
      } catch {
        return "failed: \(error)"
      }
    }

    private func askToRead() async throws -> String {
      let access = HealthKitAccess(store: store)
      try await access.ask()
      place = try await HealthKitWorkoutSource(store: store).workouts(after: place).next
      return try await access.setup() == .asked ? "asked" : "not asked"
    }

    private func saveAndReadBack() async throws -> String {
      try await seed?.save(to: store, now: .now)
      let read = try await HealthKitWorkoutSource(store: store).workouts(after: place)
      return read.records.map(Self.line).joined(separator: "; ")
    }

    private static func line(_ record: WorkoutRecord) -> String {
      let metres = record.distance.map { "\(Int($0.metres.rounded())) m" } ?? "no distance"
      do {
        _ = try WorkoutCandidate(record, now: .now, known: [])
        return "\(metres), asked about"
      } catch {
        return "\(metres), \(error)"
      }
    }
  }

  /// Asks for notifications when its button is tapped, and says what iOS
  /// answers.
  struct NotificationsHarness: View {
    private let notifications = SystemNotifications(inbox: RouteInbox())
    @State private var line = "working"

    var body: some View {
      VStack(spacing: 24) {
        Text(verbatim: line).font(.body).accessibilityIdentifier("harness.notifications")
        HarnessButton(name: "ask") {
          try? await notifications.ask()
          await show()
        }
      }
      .task { await show() }
    }

    private func show() async {
      line = await "\(notifications.permission())"
    }
  }

  private struct HarnessButton: View {
    let name: String
    let action: () async -> Void

    var body: some View {
      Button {
        Task { await action() }
      } label: {
        Text(verbatim: name).font(.body).frame(minWidth: 60, minHeight: 60)
      }
      .accessibilityIdentifier("harness.\(name)")
    }
  }
#endif
