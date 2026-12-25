import Call
import Foundation
import Gates

extension CompositionRoot {
  func callModel(root: RootModel) -> CallModel {
    CallModel(source: services, clock: clock, zone: .current) { await root.askAgain() }
  }
}
