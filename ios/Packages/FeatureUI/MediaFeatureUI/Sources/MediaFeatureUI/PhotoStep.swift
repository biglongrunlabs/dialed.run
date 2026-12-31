public import Media
public import SwiftUI
import DialedDesignSystem
import DialedDomain
import PhotosUI

public extension View {
  /// Everything a photo's step opens over a screen: the library, "Camera access
  /// is off" and "Check the blur". A screen has it once, whatever buttons on it
  /// start the step.
  func photoStep(_ step: PhotoStepModel) -> some View {
    modifier(PhotoStep(step: step))
  }
}

private struct PhotoStep: ViewModifier {
  @Bindable var step: PhotoStepModel

  func body(content: Content) -> some View {
    content
      .library(isOpen: $step.isPicking) { step.picked($0) }
      .accessOffAlert(
        .photo(.cameraOff), because: .photo(.cameraOffWhy), isPresented: $step.isCameraOff,
        instead: MenuAction(.photo(.choose)) { step.chooseFromLibrary() }
      )
      .brandSheet(
        isPresented: isChecking, SheetTitle(CopyKey.blur(.title).text), size: .full,
        leaving: step.check?.hasChanged == true ? .asks(.blur(.discardQuestion)) : .free
      ) {
        if let check = step.check {
          BlurCheck(model: check) { Task { await step.usePhoto() } }
        }
      }
  }

  private var isChecking: Binding<Bool> {
    Binding { step.check != nil } set: { isOpen in
      if !isOpen {
        step.check = nil
      }
    }
  }
}

extension View {
  /// Apple's own photo picker, which runs outside the app: it is never asked
  /// for the runner's library, and is given the one photo they pick.
  func library(isOpen: Binding<Bool>, picked: @escaping (@escaping OriginalLoad) -> Void) -> some View {
    modifier(Library(isOpen: isOpen, picked: picked))
  }
}

private struct Library: ViewModifier {
  @State private var item: PhotosPickerItem?
  @Binding var isOpen: Bool
  let picked: (@escaping OriginalLoad) -> Void

  func body(content: Content) -> some View {
    content
      .photosPicker(isPresented: $isOpen, selection: $item, matching: .images)
      .onChange(of: item) {
        guard let chosen = item else { return }
        // So that the same photo can be picked again.
        item = nil
        picked { try await chosen.loadTransferable(type: LibraryPhoto.self) }
      }
  }
}
