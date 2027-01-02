import XCTest

/// What is drawn on the screen, read from a picture of it.
extension AppPage {
  /// Waits for the page to be in the theme asked for: the first screens after
  /// a switch are still in the old one.
  func isDrawn(in theme: XCUIDevice.Appearance) -> Bool {
    becomesTrue {
      RunOptions.appearance(of: app.screenshot().image) == (theme == .dark ? "dark" : "light")
    }
  }

  /// Waits for a tile's stubbed photo, in light. It is a strong color, and the
  /// hatch and the ground are light grays, so one of its bytes is low.
  func showsItsPhoto(_ tile: XCUIElement) -> Bool {
    becomesTrue {
      let image = tile.screenshot().image
      let middle = CGPoint(x: image.size.width / 2, y: image.size.width / 2)
      return pixel(of: image, at: middle)?.min().map { $0 < 100 } ?? false
    }
  }

  /// Waits for something to be drawn on the page's ground under `element`. The
  /// blocks that stand in for what is loading have no words, so only the picture
  /// shows them.
  func isSomethingDrawn(under element: XCUIElement) -> Bool {
    becomesTrue {
      let image = app.screenshot().image
      let inside = element.frame.minX + 24
      let rows = stride(from: element.frame.maxY + 12, to: button("Log a run").frame.minY - 12, by: 12)
      return rows.contains { row in
        guard let ground = pixel(of: image, at: CGPoint(x: 4, y: row))?[1],
              let drawn = pixel(of: image, at: CGPoint(x: inside, y: row))?[1]
        else { return false }
        return abs(Int(ground) - Int(drawn)) > 3
      }
    }
  }

  /// Whether a stub's photo is drawn in the middle of `element`, on a light
  /// page. It is teal, which has next to no red; the hatch that stands in for a
  /// photo is close to white.
  func isPhotoDrawn(in element: XCUIElement) -> Bool {
    let image = element.screenshot().image
    let middle = CGPoint(x: image.size.width / 2, y: image.size.height / 2)
    guard let least = pixel(of: image, at: middle)?.min() else { return false }
    return least < 100
  }

  /// Whether nothing is drawn in the outer `margin` points of `element`, but for
  /// its fill. The outermost two and the corners are not looked at: they are its
  /// edge.
  func isPlain(around element: XCUIElement, margin: Int) -> Bool {
    let image = element.screenshot().image
    let width = Int(image.size.width), height = Int(image.size.height)
    let depths = 2 ..< margin, across = 8 ..< width - 8, down = 8 ..< height - 8
    let places = depths.flatMap { depth in
      across.flatMap { [CGPoint(x: $0, y: depth), CGPoint(x: $0, y: height - 1 - depth)] }
        + down.flatMap { [CGPoint(x: depth, y: $0), CGPoint(x: width - 1 - depth, y: $0)] }
    }
    let shades = places.compactMap { pixel(of: image, at: $0).map { Int($0[1]) } }
    guard shades.count == places.count, let least = shades.min(), let most = shades.max() else { return false }
    return most - least < 40
  }

  /// The four bytes of a pixel, one of which is always 255.
  private func pixel(of image: UIImage, at point: CGPoint) -> [UInt8]? {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    format.preferredRange = .standard
    let dot = UIGraphicsImageRenderer(size: CGSize(width: 1, height: 1), format: format).image { _ in
      image.draw(at: CGPoint(x: -point.x, y: -point.y))
    }
    guard let bytes = dot.cgImage?.dataProvider?.data as Data?, bytes.count >= 4 else { return nil }
    return Array(bytes.prefix(4))
  }
}
