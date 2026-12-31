public import DialedDesignCore
public import SwiftUI

public nonisolated extension EnvironmentValues {
  /// What the forms on screen hold. The app sets it once, at its root.
  @Entry var drafts: Drafts?
  /// Draws what the app's root has to show over a form.
  @Entry var draftCover: @MainActor () -> AnyView = { AnyView(EmptyView()) }
}

public extension View {
  /// Goes on every sheet and cover that can hold something not saved yet.
  /// While there is a `question`, a session that ends or a gate is shown over
  /// it, a tapped notification asks that first, and nothing the runner typed
  /// goes. `giveUp` is what the form's own Discard does, besides closing it.
  /// What it sends goes through `Drafts.sending`.
  func holdsDraft(_ question: CloseQuestion?, giveUp: @escaping () -> Void = {}) -> some View {
    modifier(HoldsDraft(question: question, giveUp: giveUp))
  }
}

/// Only the sheet in front can show another, so the form draws what the root
/// would.
private struct HoldsDraft: ViewModifier {
  @Environment(\.drafts) private var drafts
  @Environment(\.draftCover) private var cover
  @State private var hold = DraftHold()
  let question: CloseQuestion?
  let giveUp: () -> Void

  func body(content: Content) -> some View {
    content
      .onChange(of: question != nil) { tell() }
      .onAppear(perform: tell)
      .onDisappear { drafts?.leave(hold) }
      .asksToDiscard(question, isPresented: asks) { drafts?.discard() }
      .sheet(isPresented: shows(.logIn)) {
        cover().interactiveDismissDisabled().presentationDragIndicator(.hidden)
      }
      .fullScreenCover(isPresented: shows(.gate), content: cover)
  }

  private func tell() {
    drafts?.hold(hold, hasWork: question != nil, giveUp: giveUp)
  }

  /// Something outside the form leads away from it (iOS-1 item 7i).
  private var asks: Binding<Bool> {
    Binding {
      drafts.map { $0.isAskingToLeave && $0.isInFront(hold) } ?? false
    } set: { isAsking in
      if !isAsking {
        drafts?.stopAsking()
      }
    }
  }

  /// Only the root takes it away.
  private func shows(_ kind: Drafts.Cover) -> Binding<Bool> {
    let isShown = drafts.map { $0.cover == kind && $0.isInFront(hold) } ?? false
    return .constant(isShown)
  }
}
