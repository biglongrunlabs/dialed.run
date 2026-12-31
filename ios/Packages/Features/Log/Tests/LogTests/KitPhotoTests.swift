import DialedAPI
import DialedDesignCore
import DialedDomain
@testable import Log
import Testing

/// Photos on a kit (iOS-2 item 10): the kit goes first, and none of them can
/// lose it.
extension KitModelTests {
  /// Next was pressed with P1 picked and two photos, of which one went.
  private func oneLeft() async -> KitModel {
    photos.held = 2
    photos.going = [1]
    let model = model()
    model.toggle("P1")
    await model.next()
    return model
  }

  @Test func `they go once the run has its kit`() async {
    photos.held = 2
    photos.during = { [kept, attached] in
      #expect(kept.count == 1)
      #expect(attached.count == 0)
    }
    let model = model()
    model.toggle("P1")
    #expect(!model.isAttached)
    await model.next()
    #expect(photos.sent == ["2 to K1"])
    #expect(model.isAttached)
    #expect(attached.count == 1)
    #expect(model.closeQuestion == nil)
    #expect(model.stops == 0)
  }

  @Test func `a kit that is not on sends none`() async {
    photos.held = 1
    service.tell { $0.attach = .failure(refused("FORBIDDEN")) }
    let model = model()
    model.toggle("P1")
    await model.next()
    #expect(photos.sent.isEmpty)
    #expect(kept.count == 0)
    #expect(photos.held == 1)
    #expect(!model.isAttached)
    #expect(model.stops == 1)
  }

  @Test func `one that did not go keeps the runner here, and loses no kit`() async {
    let model = await oneLeft()
    #expect(model.isAttached)
    #expect(kept.count == 1)
    #expect(attached.count == 0)
    #expect(model.stops == 1)
    #expect(model.attaching.failure == nil)
    #expect(!model.attaching.isSending)
    #expect(!model.mayBeSaved)
    #expect(!model.isChanged)
  }

  @Test func `pressing Next again sends only the photos`() async {
    let model = await oneLeft()
    await model.next()
    #expect(photos.sent == ["2 to K1", "1 to K1"])
    #expect(service.now.attached.count == 1)
    #expect(service.now.changed.isEmpty)
    #expect(kept.count == 1)
    #expect(attached.count == 1)
  }

  @Test func `with the photo removed, Next goes on`() async {
    let model = await oneLeft()
    photos.held = 0
    await model.next()
    #expect(service.now.attached.count == 1)
    #expect(attached.count == 1)
  }

  @Test func `the suggestion that was sent is what is picked`() async {
    suggest("P2", "P1")
    photos.held = 1
    photos.going = [0]
    let model = model()
    await model.start()
    await model.acceptSuggestion()
    #expect(model.picked == ["P2", "P1"])
    #expect(!model.isChanged)
  }

  @Test func `a piece picked since goes to the kit before the photos`() async {
    let model = await oneLeft()
    service.tell { $0.options = [.success(.test(kitID: "K1"))] }
    model.toggle("P2")
    #expect(model.isChanged)
    #expect(model.closeQuestion == CloseQuestion(.log(.discardPicks)))
    photos.during = { [service] in #expect(service.now.changed.count == 1) }
    await model.next()
    #expect(service.now.changed.map(\.kit.pieceIDs) == [["P1", "P2"]])
    #expect(service.now.attached.count == 1)
    #expect(attached.count == 1)
  }

  @Test func `a change that was refused may not be saved, and the kit still is`() async {
    let model = await oneLeft()
    service.tell {
      $0.options = [.success(.test(kitID: "K1"))]
      $0.change = .failure(refused("FORBIDDEN"))
    }
    model.toggle("P2")
    await model.next()
    #expect(model.attaching.failure != nil)
    #expect(model.isAttached)
    #expect(!model.mayBeSaved)
    #expect(photos.sent.count == 1)
  }

  @Test func `a change whose answer was lost is sent again, also changed back`() async {
    let model = await oneLeft()
    service.tell {
      $0.options = [.success(.test(kitID: "K1"))]
      $0.change = .failure(APIFailure.unreachable)
    }
    model.toggle("P2")
    await model.next()
    #expect(model.mayBeSaved)
    // Whatever a later try is told.
    service.tell { $0.change = .failure(refused("FORBIDDEN")) }
    await model.next()
    #expect(model.mayBeSaved)
    service.tell { $0.change = .success(()) }
    model.toggle("P2")
    await model.next()
    #expect(service.now.changed.last?.kit.pieceIDs == ["P1"])
    #expect(!model.mayBeSaved)
    #expect(attached.count == 1)
  }

  @Test func `closing asks about photos that have not gone`() {
    let model = model()
    #expect(model.closeQuestion == nil)
    photos.held = 1
    #expect(model.closeQuestion == CloseQuestion(.blur(.discardQuestion)))
    photos.held = 2
    #expect(model.closeQuestion == CloseQuestion(.photo(.discardAll)))
    // The picks are the more to lose.
    model.toggle("P1")
    #expect(model.closeQuestion == CloseQuestion(.log(.discardPicks)))
  }

  @Test func `closing while a changed kit is on its way says that it may be saved`() async {
    let model = await oneLeft()
    photos.held = 0
    service.tell {
      $0.options = [.success(.test(kitID: "K1"))]
      $0.duringChange = { @MainActor in
        #expect(model.closeQuestion == CloseQuestion(mayBeSaved: nil))
      }
    }
    model.toggle("P2")
    await model.next()
    #expect(service.now.changed.count == 1)
  }

  @Test func `closing while they are on their way says that they may be saved`() async {
    photos.held = 1
    let model = model()
    model.toggle("P1")
    photos.during = { #expect(model.closeQuestion == CloseQuestion(mayBeSaved: nil)) }
    await model.next()
    #expect(photos.sent.count == 1)
  }
}

extension LogFlowModelTests {
  @Test func `the run keeps its kit when a photo does not go, and the verdict waits`() async throws {
    service.tell { $0.options = [.success(.test())] }
    photos.held = 1
    photos.going = [0]
    let run = ToldRun()
    let flow = flow(run)
    await flow.open()
    let model = try kit(flow)
    model.toggle("P1")
    await model.next()
    #expect(run.said == ["open", "attached K1"])
    #expect(try kit(flow) === model)
    await model.next()
    #expect(run.said == ["open", "attached K1"])
    #expect(try verdict(flow).kit.id == "K1")
  }
}
