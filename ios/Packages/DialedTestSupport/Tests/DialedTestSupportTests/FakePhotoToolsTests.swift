import CoreGraphics
import DialedDomain
import DialedPlatform
@testable import DialedTestSupport
import Foundation
import Testing

struct FakePhotoToolsTests {
  @Test func `the detector answers what it was given, or cannot look`() async throws {
    let card = try #require(TestCard.pixels)
    let face = PhotoRegion(left: 1, top: 2, width: 3, height: 4)
    let whole = PhotoRegion(left: 0, top: 0, width: 1200, height: 1600)
    #expect(try await FakeFaceDetector([face]).faces(in: card, on: whole) == [face])
    await #expect(throws: (any Error).self) { try await FakeFaceDetector.unavailable.faces(in: card, on: whole) }
  }

  @MainActor
  @Test func `the camera does what its fixture says`() async {
    for fixture in CameraFixture.allCases {
      let camera = FakeCamera(fixture)
      #expect(camera.isPresent == (fixture != .missing))
      switch await camera.takePhoto() {
      case .taken: #expect(fixture == .photo)
      case .closed: #expect(fixture == .closed || fixture == .missing)
      case .off: #expect(fixture == .denied)
      }
    }
  }

  @Test func `the test card is taller than wide, a colour in each quarter`() throws {
    let card = try #require(TestCard.pixels)
    #expect(card.width == 240)
    #expect(card.height == 320)
    let bytes = try #require(card.dataProvider?.data as Data?)
    let size = card.bitsPerPixel / 8
    let corners = [(0, 0), (239, 0), (0, 319), (239, 319)].map { left, top in
      Array(bytes[(top * card.bytesPerRow + left * size)...].prefix(3))
    }
    #expect(corners == [[200, 50, 50], [50, 150, 80], [50, 80, 200], [230, 200, 80]])
  }

  @Test func `a face is found once, on the look at the whole photo`() async throws {
    let card = try #require(TestCard.pixels)
    let face = PhotoRegion(left: 1, top: 2, width: 3, height: 4)
    let detector = FakeFaceDetector([face])
    for (width, height, found) in [(513.0, 300.0, 1), (300, 513, 1), (512, 512, 0)] {
      let part = PhotoRegion(left: 0, top: 0, width: width, height: height)
      #expect(try await detector.faces(in: card, on: part).count == found)
    }
  }
}
