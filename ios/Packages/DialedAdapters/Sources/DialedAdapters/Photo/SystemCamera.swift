public import DialedPlatform
import AVFoundation
import DialedDomain
import UIKit

/// Apple's own camera screen, over whatever the app is showing.
@MainActor
public final class SystemCamera: Camera {
  private let isAvailable: () -> Bool
  private var session: CameraSession?

  public convenience init() {
    self.init { UIImagePickerController.isSourceTypeAvailable(.camera) }
  }

  /// A test says there is none: some simulators say they have one.
  public init(isAvailable: @escaping () -> Bool) {
    self.isAvailable = isAvailable
  }

  public var isPresent: Bool {
    isAvailable()
  }

  public func takePhoto() async -> CameraAnswer {
    guard isPresent else { return .closed }
    guard await AVCaptureDevice.requestAccess(for: .video) else { return .off }
    return await show()
  }

  /// Finds the top screen only now: what was on top may have closed under the
  /// system's question.
  private func show() async -> CameraAnswer {
    guard let screen = Self.topScreen else { return .closed }
    let picker = UIImagePickerController()
    picker.sourceType = .camera
    defer { session = nil }
    return await withCheckedContinuation { waiting in
      let session = CameraSession(waiting)
      self.session = session
      picker.delegate = session
      picker.presentationController?.delegate = session
      screen.present(picker, animated: true)
      // UIKit may drop it, and then nothing would ever answer.
      if picker.presentingViewController == nil {
        session.answer(.closed)
      }
    }
  }

  private static var topScreen: UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    var top = scenes.first { $0.activationState == .foregroundActive }?.keyWindow?.rootViewController
    while let next = top?.presentedViewController {
      top = next
    }
    return top
  }
}

/// One showing of the camera. It answers once, however the screen goes away.
@MainActor
private final class CameraSession: NSObject {
  private var waiting: CheckedContinuation<CameraAnswer, Never>?

  init(_ waiting: CheckedContinuation<CameraAnswer, Never>) {
    self.waiting = waiting
  }

  /// Answers once the camera has gone: UIKit may drop a sheet that is presented
  /// while another screen is still closing.
  private func close(_ picker: UIImagePickerController, with answer: CameraAnswer) {
    picker.dismiss(animated: true) { self.answer(answer) }
  }

  fileprivate func answer(_ answer: CameraAnswer) {
    waiting?.resume(returning: answer)
    waiting = nil
  }
}

extension CameraSession: UIImagePickerControllerDelegate, UINavigationControllerDelegate {
  func imagePickerController(
    _ picker: UIImagePickerController,
    didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
  ) {
    let photo = (info[.originalImage] as? UIImage)?.upright
    close(picker, with: photo.map { .taken(OriginalPhoto(pixels: $0)) } ?? .closed)
  }

  func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
    close(picker, with: .closed)
  }
}

extension CameraSession: UIAdaptivePresentationControllerDelegate {
  func presentationControllerDidDismiss(_: UIPresentationController) {
    answer(.closed)
  }
}

private extension UIImage {
  /// The camera's pixels lie as the sensor does. Drawn, they are the right way
  /// up, and within the longest edge.
  var upright: CGImage? {
    let sides = PhotoSize(width: Int(size.width), height: Int(size.height)).fitted(within: PhotoLimits.longEdge)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    format.preferredRange = .standard
    let target = CGSize(width: sides.width, height: sides.height)
    return UIGraphicsImageRenderer(size: target, format: format).image { _ in
      draw(in: CGRect(origin: .zero, size: target))
    }.cgImage
  }
}
