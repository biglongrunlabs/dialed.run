import Call
import Gates

extension CompositionRoot {
  func callModel(root: RootModel) -> CallModel {
    CallModel(source: services, clock: clock) { await root.askAgain() }
  }
}
