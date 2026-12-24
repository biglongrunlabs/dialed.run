public import Call
public import SwiftUI
import DialedDesignCore
import DialedDesignSystem
import DialedDomain

/// The Call's tab (design 430). Its heading is the answer, so "The Call" is a
/// plain title over it.
public struct CallScreen: View {
  @Environment(\.scenePhase) private var phase
  @State private var model: CallModel
  private let logRun: () -> Void

  /// It keeps the first model it is given for as long as it is on screen.
  /// `logRun` starts a run's log.
  public init(model: CallModel, logRun: @escaping () -> Void) {
    _model = State(initialValue: model)
    self.logRun = logRun
  }

  public var body: some View {
    Screen(.call) {
      Words(.call(.title), .title)
      if let notice = model.notice {
        StaleNotice(notice, age: nil, failures: model.failures) {
          Task { await model.reload() }
        }
      }
      switch model.content {
      case .loading: CallSkeleton()
      case .nothing: EmptyView()
      case let .count(count): CountView(count: count, logRun: logRun)
      case let .call(call):
        CallHeader(model: model, call: call)
        CallAnswerView(call: call)
      }
    }
    .refreshable { await model.reload() }
    .task(id: phase) {
      if phase == .active {
        await model.appear()
      }
    }
  }
}

/// Where the hour, the verb and the kit will be.
private struct CallSkeleton: View {
  var body: some View {
    VStack(alignment: .leading, spacing: Space.step5) {
      Skeleton(.monoSm, width: 200)
      Skeleton(.display)
      ForEach(0 ..< 4, id: \.self) { _ in
        VStack(alignment: .leading, spacing: Space.step2) {
          Skeleton(.heading, width: 180)
          Skeleton(.monoXs, width: 240)
        }
      }
    }
  }
}
