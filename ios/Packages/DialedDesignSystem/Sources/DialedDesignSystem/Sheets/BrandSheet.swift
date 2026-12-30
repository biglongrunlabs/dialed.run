public import SwiftUI
import DialedDesignCore
import DialedDomain

/// How tall a sheet opens (iOS-1 item 7f).
public enum SheetSize: CaseIterable, Sendable {
  /// As tall as what it holds, with no grabber. What it holds has its height
  /// from the start: "Check the blur", whose height changed as it opened, was
  /// left at the size it began with.
  case fitted
  /// Half the screen, and dragged to full: a picker or a long form.
  case resizable
  /// The whole screen, with no grabber: a task taller than the screen, or one
  /// whose height is not known until something is read.
  case full

  func detents(holding height: CGFloat) -> Set<PresentationDetent> {
    switch self {
    case .fitted: [.height(height)]
    case .resizable: [.medium, .large]
    case .full: [.large]
    }
  }
}

/// The words at the top of a sheet. A receipt swaps them for its own, and the
/// new heading then takes focus, so the change is heard.
public struct SheetTitle: Equatable, Sendable {
  let heading: String
  let kicker: String?

  public init(_ heading: String, kicker: String? = nil) {
    self.heading = heading
    self.kicker = kicker
  }
}

public extension View {
  /// The brand's sheet: the system's own, on an opaque panel.
  func brandSheet(
    isPresented: Binding<Bool>, _ title: SheetTitle, size: SheetSize = .fitted,
    leaving: SheetLeaving = .free, @ViewBuilder content: @escaping () -> some View
  ) -> some View {
    sheet(isPresented: isPresented) {
      SheetFrame(title: title, size: size, leaving: leaving, content: content)
    }
  }
}

private struct SheetFrame<Content: View>: View {
  @Environment(\.dismiss) private var dismiss
  @State private var height: CGFloat = 0
  @State private var isAsking = false
  let title: SheetTitle
  let size: SheetSize
  let leaving: SheetLeaving
  @ViewBuilder let content: () -> Content

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.step4) {
        top
        content()
      }
      .padding(Space.step5)
      .frame(maxWidth: .infinity, alignment: .leading)
      .onGeometryChange(for: CGFloat.self, of: \.size.height) { height = $0 }
    }
    .scrollBounceBehavior(.basedOnSize)
    .ground(.sheet)
    // How a test finds the sheet, and what it scrolls.
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("sheet")
    .presentationBackground(.role(Role.panel))
    .presentationDetents(size.detents(holding: height))
    .presentationDragIndicator(size == .resizable ? .visible : .hidden)
    .interactiveDismissDisabled(leaving != .free)
    .onRefusedSwipe { isAsking = leaving.question != nil }
  }

  private var top: some View {
    HStack(alignment: .top, spacing: Space.step3) {
      VStack(alignment: .leading, spacing: Space.step1) {
        if let kicker = title.kicker {
          MonoText(Forms(kicker), .extraSmall)
        }
        Heading(Forms(title.heading), .screen).takesFocus(with: title)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      if leaving != .ownButtons {
        IconButton(.close, label: .action(.close), action: close)
          .asksToDiscard(leaving.question ?? .action(.discardQuestion), isPresented: $isAsking) { dismiss() }
      }
    }
  }

  private func close() {
    if leaving == .free {
      dismiss()
    } else {
      isAsking = leaving.question != nil
    }
  }
}
