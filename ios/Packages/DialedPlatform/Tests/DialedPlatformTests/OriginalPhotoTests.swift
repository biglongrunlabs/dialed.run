import CoreTransferable
@testable import DialedPlatform
import Foundation
import Testing
import UniformTypeIdentifiers

struct OriginalPhotoTests {
  @Test func `a picker can load one`() async throws {
    let bytes = Data("a picture".utf8)
    let photo = try await OriginalPhoto(importing: bytes, contentType: .image)
    guard case let .file(file) = photo.contents else {
      Issue.record("it is not a file")
      return
    }
    #expect(file == bytes)
  }

  @Test func `nothing can take one out again`() async throws {
    #expect(OriginalPhoto.importedContentTypes() == [.image])
    #expect(OriginalPhoto.exportedContentTypes().isEmpty)
    let photo = OriginalPhoto(file: Data("a picture".utf8))
    await #expect(throws: (any Error).self) { try await photo.exported(as: .image) }
  }
}
