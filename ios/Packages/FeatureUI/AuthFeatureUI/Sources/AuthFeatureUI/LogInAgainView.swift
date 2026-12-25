public import Auth
public import SwiftUI
import DialedDesignCore
import DialedDesignSystem
import DialedDomain

/// You were signed out, over what the runner had typed (iOS-2 item 12).
public struct LogInAgainView: View {
  @Environment(\.announcer) private var announcer
  @State private var model: LogInAgainModel

  /// It keeps the first model it is given for as long as it is on screen.
  public init(model: LogInAgainModel) {
    _model = State(initialValue: model)
  }

  private var logIn: Bindable<SignInModel> {
    Bindable(model.logIn)
  }

  public var body: some View {
    Screen(.logInAgain) {
      notice
      Heading(.auth(.logIn), .screen)
      if model.logIn.isAccountClosed {
        ClosedAccount()
      }
      form
      signOut
    }
    .webPage(logIn.page) {}
    .onAppear {
      announcer.say("\(CopyKey.auth(.signedOut).text). \(CopyKey.auth(.stillHere).text)")
    }
  }

  private var notice: some View {
    VStack(alignment: .leading, spacing: Space.step1) {
      MonoText(Forms(CopyKey.auth(.signedOut).text), .extraSmall, in: Role.hivizText)
      Words(.auth(.stillHere))
    }
    .padding(Space.step4)
    .frame(maxWidth: .infinity, alignment: .leading)
    .ground(.ink, in: Rectangle())
    .accessibilityElement(children: .combine)
  }

  private var form: some View {
    FormStack(
      logIn.form, ButtonWords(.auth(.logIn), working: .auth(.loggingIn)), .ink,
      ifItFails: .auth(.notSignedIn), submit: submit
    ) { scope in
      FormField(.email, in: scope, text: logIn.email)
        .textContentType(.username)
        .keyboardType(.emailAddress)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
      SecureFormField(.password, in: scope, text: logIn.password)
        .textContentType(.password)
      WebLink(.auth(.forgot)) { model.logIn.page = .forgotPassword }
    }
  }

  private var signOut: some View {
    ControlAction(model.signingOut, ifItFails: .action(.signOut), run: confirmed) {
      VStack(spacing: 0) {
        Words(.auth(.notYou), .small)
        LinkButton(.action(.signOut), action: model.askToSignOut)
      }
      .frame(maxWidth: .infinity)
      .confirmationDialog(
        CopyKey.action(.signOutQuestion).text, isPresented: $model.isAsking, titleVisibility: .visible
      ) {
        Button(CopyKey.action(.signOut).text, role: .destructive, action: confirmed)
        // Not `.cancel`: beside the button that asked, iOS leaves that one out.
        Button(CopyKey.auth(.cancel).text) {}
      } message: {
        Text(verbatim: CopyKey.auth(.changesLost).text)
      }
    }
  }

  private func submit() {
    Task { await model.logIn.submit() }
  }

  private func confirmed() {
    Task { await model.signOut() }
  }
}
