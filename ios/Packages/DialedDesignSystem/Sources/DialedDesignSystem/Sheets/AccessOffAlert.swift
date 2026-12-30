public import DialedDomain
public import SwiftUI
import UIKit

public extension View {
  /// Says that the runner turned a permission off, in the system's own alert:
  /// the way to Settings, and what can be done without it.
  func accessOffAlert(
    _ title: CopyKey, because why: CopyKey, isPresented: Binding<Bool>, instead: MenuAction
  ) -> some View {
    modifier(AccessOffAlert(title: title, why: why, isPresented: isPresented, instead: instead))
  }
}

private struct AccessOffAlert: ViewModifier {
  @Environment(\.openURL) private var openURL
  let title: CopyKey
  let why: CopyKey
  @Binding var isPresented: Bool
  let instead: MenuAction

  func body(content: Content) -> some View {
    content.alert(title.text, isPresented: $isPresented) {
      Button(CopyKey.action(.openSettings).text) {
        if let settings = URL(string: UIApplication.openSettingsURLString) {
          openURL(settings)
        }
      }
      Button(instead.words.text, action: instead.run)
      Button(CopyKey.action(.cancel).text, role: .cancel) {}
    } message: {
      Text(verbatim: why.text)
    }
  }
}
