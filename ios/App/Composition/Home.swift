import Gates
import Shell

extension CompositionRoot {
  func homeVisits(root: RootModel) -> HomeVisits {
    HomeVisits(inbox: inbox, drafts: root.drafts)
  }

  func homeModel(_ visit: HomeVisit, root: RootModel) -> HomeModel {
    HomeModel(logsRunsHere: runEdges != nil, visit: visit) {
      await root.askAgain()
    } signOut: {
      try await root.signOut()
    }
  }
}
