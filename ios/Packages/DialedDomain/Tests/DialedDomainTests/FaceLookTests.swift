@testable import DialedDomain
import Testing

struct FaceLookTests {
  private func box(_ left: Double, _ top: Double, _ width: Double, _ height: Double) -> PhotoRegion {
    PhotoRegion(left: left, top: top, width: width, height: height)
  }

  @Test func `a photo is looked at whole, then in tiles, row by row`() {
    #expect(FaceLook.parts(of: PhotoSize(width: 1000, height: 600)) == [
      box(0, 0, 1000, 600),
      box(0, 0, 512, 512), box(384, 0, 512, 512), box(488, 0, 512, 512),
      box(0, 88, 512, 512), box(384, 88, 512, 512), box(488, 88, 512, 512)
    ])
  }

  @Test func `a photo no larger than a tile is looked at once`() {
    #expect(FaceLook.parts(of: PhotoSize(width: 512, height: 512)) == [box(0, 0, 512, 512)])
    #expect(FaceLook.parts(of: PhotoSize(width: 300, height: 513)) == [
      box(0, 0, 300, 513), box(0, 0, 300, 512), box(0, 1, 300, 512)
    ])
    #expect(FaceLook.parts(of: PhotoSize(width: 513, height: 300)).count == 3)
  }

  @Test(arguments: [
    PhotoSize(width: 2048, height: 1536), PhotoSize(width: 1152, height: 2048), PhotoSize(width: 897, height: 896)
  ])
  func `a face an eighth of a tile's side is whole in some tile, wherever it is`(size: PhotoSize) {
    let tiles = FaceLook.parts(of: size).dropFirst()
    let face = 128.0
    for tile in tiles {
      #expect(tile.left >= 0 && tile.left + tile.width <= Double(size.width))
      #expect(tile.top >= 0 && tile.top + tile.height <= Double(size.height))
    }
    for top in stride(from: 0, through: Double(size.height) - face, by: 1) {
      #expect(tiles.contains { $0.top <= top && top + face <= $0.top + $0.height })
    }
    for left in stride(from: 0, through: Double(size.width) - face, by: 1) {
      #expect(tiles.contains { $0.left <= left && left + face <= $0.left + $0.width })
    }
  }

  @Test func `a box found on a tile is placed on the photo`() {
    #expect(box(5, 6, 7, 8).moved(from: box(384, 88, 512, 512)) == box(389, 94, 7, 8))
  }

  @Test func `one face found twice is one box, round both`() {
    #expect(FaceLook.faces([box(100, 100, 40, 40), box(110, 90, 40, 44)]) == [box(100, 90, 50, 50)])
    #expect(FaceLook.faces([box(100, 100, 40, 40), box(110, 110, 10, 10)]) == [box(100, 100, 40, 40)])
  }

  @Test func `half is not enough, and boxes apart either way stay two`() {
    let first = box(100, 100, 40, 40)
    let others = [
      box(120, 100, 40, 40), box(100, 120, 40, 40), box(300, 100, 40, 40),
      box(100, 300, 40, 40), box(300, 300, 40, 40)
    ]
    for other in others {
      #expect(FaceLook.faces([first, other]) == [first, other])
    }
    #expect(FaceLook.faces([first, box(119, 100, 40, 40)]).count == 1)
    #expect(FaceLook.faces([first, box(100, 119, 40, 40)]).count == 1)
  }

  @Test func `a box that joins two makes one of all three`() {
    let ends = [box(0, 0, 40, 40), box(30, 0, 40, 40)]
    #expect(FaceLook.faces(ends) == ends)
    #expect(FaceLook.faces(ends + [box(15, 0, 40, 40)]) == [box(0, 0, 70, 40)])
  }

  @Test func `no box is no face`() {
    #expect(FaceLook.faces([]).isEmpty)
  }
}
