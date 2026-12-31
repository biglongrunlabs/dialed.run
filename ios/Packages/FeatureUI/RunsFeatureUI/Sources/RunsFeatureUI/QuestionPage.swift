import DialedDesignCore
import DialedDesignSystem
import DialedDomain
import SwiftUI

/// The page before each of Apple's two questions (iOS-1 item 10f, iOS-2 item
/// 22). Continue is its only way out.
struct QuestionPage: View {
  private let question: HealthSetupStep
  private let goOn: () -> Void

  init(_ question: HealthSetupStep, goOn: @escaping () -> Void) {
    self.question = question
    self.goOn = goOn
  }

  var body: some View {
    PermissionPrimer(CopyKey.runs(title).text, goOn: goOn) {
      Words(why, .lead, in: .quiet)
      VStack(alignment: .leading, spacing: 0) {
        ForEach(reasons, id: \.name) { reason in
          Rule()
          VStack(alignment: .leading, spacing: Space.step1) {
            Words(Forms(CopyKey.runs(reason.name).text), .body, isStrong: true)
            Words(.runs(reason.why), .small, in: .quiet)
          }
          .padding(.vertical, Space.step3)
          .accessibilityElement(children: .combine)
        }
      }
    }
    // One page takes the other's place, so VoiceOver starts at its top.
    .id(question)
    .onAppear { AccessibilityNotification.ScreenChanged().post() }
  }

  private var title: RunsCopy {
    switch question {
    case .health: .healthTitle
    case .notifications: .noticeTitle
    }
  }

  private var why: CopyKey {
    switch question {
    case .health: .paragraph(.healthAsks, .healthSaves, .healthChoice)
    case .notifications: .runs(.noticeWhy)
    }
  }

  private var reasons: [(name: RunsCopy, why: RunsCopy)] {
    switch question {
    case .health:
      [
        (.workouts, .workoutsWhy), (.distance, .distanceWhy), (.routes, .routesWhy),
        (.effort, .effortWhy)
      ]
    case .notifications: [(.noticeSays, .noticeSaysWhy), (.noticeWhen, .noticeWhenWhy)]
    }
  }
}
