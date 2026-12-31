public import Foundation
public import Runs
public import SwiftUI
import DialedDesignCore
import DialedDesignSystem
import DialedDomain

/// Log a run, over the tabs: the runs from Apple Health that are ready to log,
/// or how to get them there (iOS-1 item 10f). A run opens its flow on top, so
/// Back returns to the list.
public struct LogRunView<Flow: View>: View {
  @Environment(\.scenePhase) private var phase
  @State private var model: LogRunModel
  /// Each run is a page over the list, which Back returns to.
  @State private var path: NavigationPath
  private let looks: Int
  private let close: () -> Void
  private let flow: (UUID) -> Flow

  /// It keeps the first model it is given for as long as it is on screen.
  /// It starts at the run `opening`, with the list behind it, or at the list.
  /// `looks` counts the looks at Apple Health that have ended. `flow` logs one
  /// run, named by its workout.
  public init(
    model: LogRunModel, opening: UUID?, looks: Int, close: @escaping () -> Void,
    @ViewBuilder flow: @escaping (UUID) -> Flow
  ) {
    _model = State(initialValue: model)
    _path = State(initialValue: NavigationPath([opening].compactMap(\.self)))
    self.looks = looks
    self.close = close
    self.flow = flow
  }

  public var body: some View {
    // A question's page lies over the list, which goes on loading under it.
    ZStack {
      list.accessibilityHidden(model.question != nil)
      if let question = model.question {
        QuestionPage(question) { Task { await model.proceed() } }
      }
    }
    .onChange(of: phase) { _, now in
      if now == .active {
        load()
      }
    }
    .onChange(of: looks) { Task { await model.looked() } }
    .webPage($model.page, closed: load)
  }

  private var list: some View {
    NavigationStack(path: $path) {
      Screen(.logRun) {
        Heading(.runs(.title), .screen)
        RunsOnHand(model: model)
        VStack(spacing: 0) {
          // A list of runs ends in its own line.
          if !model.hasRuns {
            Rule()
          }
          WebRow(.runs(.byHand)) { model.enterByHand() }
        }
      }
      .closeOnBar(at: .topBarLeading, close)
      // The bar is outside what the question's page covers for VoiceOver.
      .toolbar(model.question == nil ? .automatic : .hidden, for: .navigationBar)
      .navigationDestination(for: UUID.self, destination: flow)
      .task { await model.load() }
    }
  }

  private func load() {
    Task { await model.load() }
  }
}

private extension LogRunModel {
  var hasRuns: Bool {
    if case .ready = content {
      true
    } else {
      false
    }
  }
}

/// What there is to log, over "Enter a run by hand".
private struct RunsOnHand: View {
  let model: LogRunModel

  var body: some View {
    switch model.content {
    case .loading:
      Skeleton(TypeStep.body)
      Skeleton(TypeStep.body)
    case .byHandOnly: EmptyView()
    case .offerHealth: HealthOffer { Task { await model.setUp() } }
    case .noneYet: NoneYet()
    case let .ready(rows):
      ListSection(Forms(CopyKey.runs(.ready).text), rows, style: .ruled) { RunLink(row: $0) }
    }
  }
}

/// A run in the list. All of it answers a tap, and is heard as one line.
private struct RunLink: View {
  let row: RunRow

  var body: some View {
    NavigationLink(value: row.id) {
      VStack(alignment: .leading, spacing: Space.step1) {
        WrappingRows(gap: Space.step2) {
          Words(row.heading, .lead, isStrong: true)
          if let place = row.place {
            Words(place, .lead, in: .muted)
          }
        }
        MonoText(when, .extraSmall, in: .muted)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.vertical, Space.step3)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .combine)
  }

  private var when: Forms {
    guard let took = row.duration else { return Forms(row.start) }
    return Forms(shown: "\(row.start) · \(took.shown)", said: "\(row.start), \(took.said)")
  }
}

private struct HealthOffer: View {
  let setUp: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      Words(Forms(CopyKey.runs(.offer).text), .lead, isStrong: true)
        .accessibilityAddTraits(.isHeader)
      Words(.runs(.offerWhy), .body, in: .quiet)
      ActionButton(.runs(.setItUp), .ink, action: setUp)
    }
    .padding(Space.step4)
    .background(.role(.panel), in: card)
    .overlay { card.strokeBorder(.role(.hairline)) }
  }

  private var card: RoundedRectangle {
    RoundedRectangle(cornerRadius: Radius.card)
  }
}

/// iOS never says that reading was refused, so this covers both (item 10f).
private struct NoneYet: View {
  @Environment(\.openURL) private var openURL

  var body: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      Heading(.runs(.noneYet), .section)
      Words(.runs(.noneYetWhy), .body, in: .quiet)
    }
    Words(.paragraph(.noneYetFinished, .noneYetCheck), .small, in: .quiet)
    ActionButton(.runs(.openSettings), .secondary) {
      if let settings = URL(string: UIApplication.openSettingsURLString) {
        openURL(settings)
      }
    }
  }
}

/// The line over a row that stands in no titled list.
struct Rule: View {
  var body: some View {
    Rectangle().fill(.role(.hairline)).frame(height: 1).accessibilityHidden(true)
  }
}
