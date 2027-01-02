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
      .environment(\.enclosingDraft, EnclosingDraft(question: question, giveUp: giveUp))
      // One that is covered stays behind what covers it.
      .onChange(of: question != nil) { drafts?.update(hold, hasWork: question != nil, giveUp: giveUp) }
      .onAppear { drafts?.hold(hold, hasWork: question != nil, giveUp: giveUp) }
      .onDisappear { drafts?.leave(hold) }
      .asksToDiscard(question, isPresented: asks) { drafts?.discard() }
      .sheet(isPresented: shows(.logIn)) {
        cover().interactiveDismissDisabled().presentationDragIndicator(.hidden)
      }
      .fullScreenCover(isPresented: shows(.gate), content: cover)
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

/// What the form holds that a cover was opened from.
private struct EnclosingDraft {
  let question: CloseQuestion?
  let giveUp: () -> Void
}

private extension EnvironmentValues {
  @Entry var enclosingDraft: EnclosingDraft?
}

extension View {
  /// Goes on a cover that a part of a form opens, where the part does not know
  /// what the form holds: the cover is then in front, and holds the same.
  func holdsEnclosingDraft() -> some View {
    modifier(HoldsEnclosingDraft())
  }
}

private struct HoldsEnclosingDraft: ViewModifier {
  @Environment(\.enclosingDraft) private var draft

  func body(content: Content) -> some View {
    if let draft {
      content.holdsDraft(draft.question, giveUp: draft.giveUp)
    } else {
      content
    }
  }
}
