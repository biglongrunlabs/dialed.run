public import CoreGraphics
public import DialedDomain
public import DialedPlatform
import Vision

/// Apple's face detector. It runs on the phone and sends nothing.
public struct VisionFaceDetector: FaceDetector {
  public init() {}

  public func faces(in photo: CGImage, on part: PhotoRegion) async throws -> [PhotoRegion] {
    let size = CGSize(width: part.width, height: part.height)
    let place = CGRect(origin: CGPoint(x: part.left, y: part.top), size: size)
    guard let pixels = photo.cropping(to: place) else { throw PhotoFailure.unreadable }
    return try await DetectFaceRectanglesRequest().perform(on: pixels).map { face in
      let box = face.boundingBox.toImageCoordinates(size, origin: .upperLeft)
      return PhotoRegion(left: box.minX, top: box.minY, width: box.width, height: box.height)
    }
  }
}
