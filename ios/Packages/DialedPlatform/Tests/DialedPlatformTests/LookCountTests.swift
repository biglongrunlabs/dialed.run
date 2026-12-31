import DialedPlatform
import Testing

@MainActor
struct LookCountTests {
  @Test func `each look that ends is counted`() {
    let looks = LookCount()
    #expect(looks.ended == 0)
    looks.add()
    looks.add()
    #expect(looks.ended == 2)
  }
}
