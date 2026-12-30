@testable import DialedDomain
import Testing

/// The blur's geometry, against the web's own answers.
struct PhotoTests {
  private let web: PhotoFile

  init() throws {
    web = try Golden("photo").file
  }

  @Test func `a photo is scaled down as the web scales it, and never up`() {
    for row in web.fitWithin {
      #expect(row.photo.size.fitted(within: PhotoLimits.longEdge) == row.out.size)
    }
  }

  @Test func `a face's box is grown round its own middle`() {
    for row in web.padded {
      #expect(row.box.region.padded() == row.out.region)
    }
  }

  @Test func `only the part of a box on the photo is covered`() {
    for row in web.clamped {
      #expect(row.box.region.clamped(to: row.photo.size) == row.out?.region)
    }
  }

  @Test func `a tap covers a square round it, a tenth of the short side`() {
    for row in web.tapRegion {
      var marks = BlurMarks(on: row.photo.size)
      marks.tap(left: row.point.left, top: row.point.top)
      #expect(marks.marks == [BlurMark(row.out.region, .tapped)])
    }
  }

  @Test func `a tap takes away the smallest blur under it, or covers a bare spot`() {
    for row in web.afterTap {
      var marks = BlurMarks(on: row.photo.size, row.before.map(\.mark))
      marks.tap(left: row.point.left, top: row.point.top)
      #expect(marks.marks == row.out.map(\.mark))
    }
  }

  @Test func `a cell is a ninth of the photo`() throws {
    for row in web.cells {
      let cell = try #require(BlurCell(rawValue: row.index))
      #expect(cell.region(in: row.photo.size) == row.region.region)
    }
    #expect(BlurCell.allCases.map(\.rawValue) == Array(0 ..< 9))
  }

  @Test func `pressing a cell uncovers what it holds, or covers it whole`() throws {
    for row in web.afterCell {
      let cell = try #require(BlurCell(rawValue: row.index))
      var marks = BlurMarks(on: row.photo.size, row.before.map(\.mark))
      #expect(marks.isCovered(cell) == row.isCovered)
      marks.toggle(cell)
      #expect(marks.marks == row.out.map(\.mark))
      #expect(marks.isCovered(cell) == !row.isCovered)
    }
  }

  @Test func `a mark is reduced to the web's blocks, in whole pixels outwards`() throws {
    for row in web.coveredBlocks {
      let mark = try BlurMark(row.box.region, #require(.init(rawValue: row.source)))
      let blocks = BlurMarks(on: row.photo.size, [mark]).blocks
      guard let out = row.out?.region else {
        #expect(blocks.isEmpty)
        continue
      }
      let found = try #require(blocks.first)
      #expect(found.columns == row.columns)
      #expect(found.rows == row.rows)
      // Never less than the web covers, and never a whole pixel more.
      let left = out.left - Double(found.left)
      let top = out.top - Double(found.top)
      let right = Double(found.left + found.width) - (out.left + out.width)
      let bottom = Double(found.top + found.height) - (out.top + out.height)
      for spare in [left, top, right, bottom] {
        #expect((0 ..< 1).contains(spare))
      }
      #expect(found.left + found.width <= row.photo.width)
      #expect(found.top + found.height <= row.photo.height)
    }
  }

  @Test func `marks are drawn in the order they were made, and one off the photo is not`() {
    let near = BlurMark(PhotoRegion(left: 0, top: 0, width: 12, height: 6), .tapped)
    let off = BlurMark(PhotoRegion(left: 900, top: 0, width: 10, height: 10), .tapped)
    let far = BlurMark(PhotoRegion(left: 50, top: 0, width: 6, height: 12), .tapped)
    let marks = BlurMarks(on: PhotoSize(width: 100, height: 100), [near, off, far])
    #expect(marks.blocks.map(\.left) == [0, 50])
    #expect(marks.blocks.map(\.rows) == [3, 12])
  }
}
