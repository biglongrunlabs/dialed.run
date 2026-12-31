import Gates
import Shell

extension CompositionRoot {
  func homeModel(root: RootModel) -> HomeModel {
    HomeModel(logsRunsHere: runEdges != nil) {
      await root.askAgain()
    } signOut: {
      try await root.signOut()
    }
  }
}
