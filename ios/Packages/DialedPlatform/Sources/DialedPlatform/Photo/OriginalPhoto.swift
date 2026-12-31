public import CoreGraphics
public import CoreTransferable
import Foundation
import UniformTypeIdentifiers

/// A photo as it was taken, with every face in it. It can be made and handed
/// to `PhotoDraft.open`, and nothing outside this package can look inside: a
/// screen that holds one has nothing to save or send.
///
/// A photo picker loads it by type, so the bytes never reach the screen.
public struct OriginalPhoto: Sendable, Transferable {
  enum Contents: Sendable {
    case file(Data)
    case pixels(CGImage)
  }

  let contents: Contents

  /// A picture file's bytes, from the runner's library.
  init(file: Data) {
    contents = .file(file)
  }

  /// What the camera saw, the right way up and within the longest edge.
  public init(pixels: CGImage) {
    contents = .pixels(pixels)
  }

  public static var transferRepresentation: some TransferRepresentation {
    DataRepresentation(importedContentType: .image) { OriginalPhoto(file: $0) }
  }
}
