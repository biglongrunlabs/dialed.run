import CoreGraphics
import UIKit

/// A made-up face, shaded enough for a detector to take it for one. It is
/// nobody's.
struct DrawnFace {
  let place: CGRect
  let page: CGContext

  /// Where a face drawn there has its eyes and its mouth.
  static func features(of place: CGRect) -> [CGPoint] {
    [(0.29, 0.45), (0.71, 0.45), (0.5, 0.765)].map { across, down in
      CGPoint(x: place.minX + place.width * across, y: place.minY + place.height * down)
    }
  }

  func draw() {
    // Hair and a neck.
    fill(oval(0.5, 0.42, 1.16, 1.02), Shade(0.2, 0.13, 0.08))
    page.setFillColor(red: 0.72, green: 0.52, blue: 0.41, alpha: 1)
    page.fill(oval(0.5, 1.05, 0.36, 0.4))
    page.saveGState()
    page.addEllipse(in: oval(0.5, 0.52, 0.92, 0.96))
    page.clip()
    drawSkin()
    drawEyes()
    drawNoseAndMouth()
    page.restoreGState()
  }

  /// Lit from the middle: circles from the outside in, each a little lighter.
  private func drawSkin() {
    let middle = Shade(0.95, 0.78, 0.67)
    let cheek = Shade(0.88, 0.68, 0.56)
    let edge = Shade(0.62, 0.43, 0.33)
    fill(place.insetBy(dx: -place.width, dy: -place.height), edge)
    for step in 0 ..< 40 {
      let part = 1 - Double(step) / 40
      let radius = place.height * 0.56 * part
      let circle = CGRect(x: place.midX, y: place.midY, width: 0, height: 0)
        .insetBy(dx: -radius, dy: -radius)
      let shade = part <= 0.6
        ? middle.mixed(with: cheek, part / 0.6)
        : cheek.mixed(with: edge, (part - 0.6) / 0.4)
      fill(circle, shade)
    }
  }

  private func drawEyes() {
    for side in [0.29, 0.71] {
      blur(oval(side, 0.44, 0.24, 0.07), Shade(0.55, 0.36, 0.28, 0.7))
      fill(oval(side, 0.45, 0.19, 0.055), Shade(0.95, 0.94, 0.92))
      fill(oval(side, 0.45, 0.085, 0.056), Shade(0.25, 0.16, 0.1))
      fill(oval(side, 0.45, 0.045, 0.03), Shade(0.02, 0.02, 0.02))
      fill(oval(side, 0.375, 0.25, 0.025), Shade(0.2, 0.13, 0.08))
    }
  }

  private func drawNoseAndMouth() {
    blur(oval(0.5, 0.63, 0.2, 0.045), Shade(0.6, 0.4, 0.31, 0.8))
    blur(oval(0.5, 0.52, 0.06, 0.2), Shade(0.97, 0.82, 0.72, 0.6))
    for side in [0.45, 0.55] {
      fill(oval(side, 0.64, 0.045, 0.015), Shade(0.35, 0.2, 0.15))
    }
    blur(oval(0.5, 0.765, 0.34, 0.06), Shade(0.7, 0.33, 0.3))
    fill(oval(0.5, 0.763, 0.33, 0.012), Shade(0.4, 0.15, 0.14))
  }

  /// An oval by its middle and size, as parts of the face's.
  private func oval(_ across: Double, _ down: Double, _ width: Double, _ height: Double) -> CGRect {
    CGRect(
      x: place.minX + place.width * (across - width / 2),
      y: place.minY + place.height * (down - height / 2),
      width: place.width * width, height: place.height * height
    )
  }

  private func fill(_ oval: CGRect, _ shade: Shade) {
    page.setFillColor(shade.color)
    page.fillEllipse(in: oval)
  }

  private func blur(_ oval: CGRect, _ shade: Shade) {
    page.saveGState()
    page.setShadow(offset: .zero, blur: place.height * 0.03, color: shade.color)
    fill(oval, shade)
    page.restoreGState()
  }
}

private struct Shade {
  let red: Double
  let green: Double
  let blue: Double
  let alpha: Double

  var color: CGColor {
    UIColor(red: red, green: green, blue: blue, alpha: alpha).cgColor
  }

  init(_ red: Double, _ green: Double, _ blue: Double, _ alpha: Double = 1) {
    self.red = red
    self.green = green
    self.blue = blue
    self.alpha = alpha
  }

  func mixed(with other: Shade, _ part: Double) -> Shade {
    Shade(
      red + (other.red - red) * part, green + (other.green - green) * part,
      blue + (other.blue - blue) * part
    )
  }
}
