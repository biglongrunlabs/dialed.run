public import Gates
public import SwiftUI
import DialedDesignCore
import DialedDesignSystem
import DialedDomain

/// One thing to finish on the website before the app goes on (iOS-2 item 13).
public struct FinishFirstView: View {
  @State private var model: FinishFirstModel

  /// It keeps the first model it is given for as long as it is on screen.
  public init(model: FinishFirstModel) {
    _model = State(initialValue: model)
  }

  public var body: some View {
    Screen(.finishFirst, .signedOut) {
      Heading(model.unfinished.title, .screen)
      Words(model.unfinished.why)
      WebButton(model.unfinished.action, .ink, action: model.open)
      ControlAction(model.signingOut, ifItFails: .action(.stillSignedIn), run: signOut) {
        SubmitButton(
          ButtonWords(.action(.signOut), working: .action(.signingOut)), .secondary,
          isSending: model.signingOut.isSending, action: signOut
        )
      }
    }
    .webPage($model.page) {
      Task { await model.pageClosed() }
    }
  }

  private func signOut() {
    Task { await model.signOut() }
  }
}
