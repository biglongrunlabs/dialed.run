public import CoreGraphics
public import DialedDomain
public import DialedPlatform
import Vision
#if targetEnvironment(simulator)
  import CoreML
#endif

/// Apple's face detector. It runs on the phone and sends nothing.
public struct VisionFaceDetector: FaceDetector {
  public init() {}

  public func faces(in photo: CGImage, on part: PhotoRegion) async throws -> [PhotoRegion] {
    let size = CGSize(width: part.width, height: part.height)
    let place = CGRect(origin: CGPoint(x: part.left, y: part.top), size: size)
    guard let pixels = photo.cropping(to: place) else { throw PhotoFailure.unreadable }
    return try await Self.request.perform(on: pixels).map { face in
      let box = face.boundingBox.toImageCoordinates(size, origin: .upperLeft)
      return PhotoRegion(left: box.minX, top: box.minY, width: box.width, height: box.height)
    }
  }

  #if targetEnvironment(simulator)
    /// On a simulator's graphics hardware a look fails with "Could not
    /// create inference context". On the processor it works. This is only in
    /// simulator builds: on a phone, Apple picks the hardware.
    private static var request: DetectFaceRectanglesRequest {
      var request = DetectFaceRectanglesRequest()
      let processor = MLComputeDevice.allComputeDevices.first { device in
        if case .cpu = device {
          true
        } else {
          false
        }
      }
      request.setComputeDevice(processor, for: .main)
      return request
    }
  #else
    private static var request: DetectFaceRectanglesRequest {
      DetectFaceRectanglesRequest()
    }
  #endif
}
