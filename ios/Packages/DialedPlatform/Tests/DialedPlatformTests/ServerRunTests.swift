import DialedDomain
import DialedPlatform
import Testing

struct ServerRunTests {
  private let bare = ServerRun(distance: Distance(metres: 7000), kitID: nil, hasVerdict: false)

  @Test func `it keeps what the server said`() {
    let judged = ServerRun(distance: Distance(metres: 9978), kitID: "K1", hasVerdict: true)
    #expect(judged.distance == Distance(metres: 9978))
    #expect(judged.kitID == "K1")
    #expect(judged.hasVerdict)
    #expect(bare.kitID == nil)
    #expect(!bare.hasVerdict)
  }

  @Test(arguments: [
    ServerRun(distance: Distance(metres: 7001), kitID: nil, hasVerdict: false),
    ServerRun(distance: Distance(metres: 7000), kitID: "K1", hasVerdict: false),
    ServerRun(distance: Distance(metres: 7000), kitID: nil, hasVerdict: true)
  ])
  func `a change to any of it is a change to the run`(changed: ServerRun) {
    #expect(changed != bare)
  }
}
