import AuthFeatureUI
import CallFeatureUI
import ClosetFeatureUI
import DialedDebugHooks
import DialedDesignSystem
import DialedDomain
import FeedFeatureUI
import Gates
import GatesFeatureUI
import Shell
import ShellFeatureUI
import SwiftUI

/// The app's entry point. It holds no logic: `CompositionRoot` builds every
/// dependency, and screens come from the feature packages.
@main
struct DialedApp: App {
  private let root: CompositionRoot
  @State private var model: RootModel

  init() {
    let root = CompositionRoot(environment: ProcessInfo.processInfo.environment)
    self.root = root
    _model = State(initialValue: root.rootModel())
  }

  var body: some Scene {
    WindowGroup {
      DebugScreen(root.debug) {
        RootView(model: model) {
          SignInView(model: root.signInModel())
        } logInAgain: { account in
          LogInAgainView(model: root.logInAgainModel(account, root: model))
        } finishFirst: { unfinished in
          FinishFirstView(model: FinishFirstModel(unfinished, root: model))
        } home: {
          HomeView(model: root.homeModel(root: model)) { tab, home in
            switch tab {
            case .feed:
              FeedView(
                model: root.feedModel(root: model) { home.tab = .call }, pagesClosed: home.pagesClosed
              ) { run in
                root.entryModel(run, root: model)
              }
            case .closet:
              ClosetView(model: root.closetModel(root: model)) { piece, units in
                root.pieceModel(piece, in: units, root: model)
              } photoEdit: { piece, page in
                PiecePhotoEditor(root.editingPhoto(of: piece, root: model), on: page)
              } adding: { adding, photo in
                AddPieceScreen(root.addingPiece(adding, root: model), photo: photo)
              }
            case .call:
              CallScreen(model: root.callModel(root: model), pagesClosed: home.pagesClosed)
            case .you: YouView(model: home)
            }
          }
        }
        .environment(\.website, Website(root.website, door: root.websiteDoor))
      }
    }
  }
}
