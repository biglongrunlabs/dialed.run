public import DialedDomain
public import Shell
public import SwiftUI
import DialedDesignSystem

/// The signed-in app: its four tabs, and Log a run above them (iOS-1 item 7a,
/// iOS-2 item 26). `page` answers each tab's first screen, and `logRun` the
/// screen that button opens over them.
public struct HomeView<Page: View, LogRun: View>: View {
  @State private var model: HomeModel
  private let page: (AppTab, HomeModel) -> Page
  private let logRun: (HomeModel) -> LogRun

  /// It keeps the first model it is given for as long as it is on screen.
  public init(
    model: HomeModel, @ViewBuilder page: @escaping (AppTab, HomeModel) -> Page,
    @ViewBuilder logRun: @escaping (HomeModel) -> LogRun
  ) {
    _model = State(initialValue: model)
    self.page = page
    self.logRun = logRun
  }

  public var body: some View {
    AppShell($model.tab, logRun: model.logRun) { tab in
      NavigationStack { page(tab, model) }
    }
    .fullScreenCover(isPresented: $model.isLoggingRun) { logRun(model) }
    .webPage($model.page)
    .onAppear { model.appeared() }
    .environment(\.webPageClosed) {
      Task { await model.pageClosed() }
    }
  }
}
