import DialedAPI
import DialedDesignCore
import DialedDomain
import Foundation
@testable import Log
import Testing

extension KitModelTests {
  // MARK: Who sees it

  @Test func `it starts at the runner's own default, and goes as picked`() async {
    let model = model(.test(audience: .world))
    #expect(model.canShare)
    #expect(model.audience == .world)
    model.toggle("P1")
    model.share(with: .private)
    #expect(model.audience == .private)
    #expect(model.page == nil)
    await model.next()
    #expect(service.now.audiences == [.private])
  }

  @Test func `the suggestion goes to whoever is shown too`() async {
    suggest("P2")
    let model = model()
    await model.start()
    await model.acceptSuggestion()
    #expect(service.now.audiences == [.runners])
  }

  @Test func `what was picked stays when the closet is read again`() async {
    service.tell { $0.options = [.success(.test(audience: .world))] }
    let untouched = model()
    await untouched.reload()
    #expect(untouched.audience == .world)
    let picked = model()
    picked.share(with: .private)
    await picked.reload()
    #expect(picked.audience == .private)
  }

  @Test func `a runner with no confirmed email sends it private`() async {
    let model = model(sharing: Sharing(email: .unconfirmed))
    #expect(!model.canShare)
    #expect(model.audience == .private)
    model.share(with: .runners)
    #expect(model.page == .confirmEmail)
    model.toggle("P1")
    await model.next()
    #expect(service.now.audiences == [.private])
  }

  @Test func `confirming it on the web gives the choice back`() async {
    let model = model(.test(audience: .private), sharing: Sharing(email: .unconfirmed))
    #expect(model.totals == .unknown)
    service.tell {
      $0.options = [.success(.test())]
      $0.isConfirmed = .success(true)
      $0.isCounted = .success(true)
    }
    await model.reload()
    #expect(model.canShare)
    #expect(model.audience == .runners)
    #expect(model.totals == .counted)
  }

  @Test func `whether the runner can share is asked again before it is sent`() async {
    service.tell { $0.isConfirmed = .success(false) }
    let model = model()
    #expect(model.canShare)
    model.toggle("P1")
    await model.next()
    #expect(!model.canShare)
    #expect(service.now.audiences == [.private])
  }

  // MARK: A run that had a kit by then

  @Test(arguments: [
    Kit.test(pieces: [.test("P2")]),
    .test(answer: KitAnswer(audience: .world), pieces: [.test("P1")])
  ])
  func `the first kit sent is put over the one it was answered with`(had: Kit) async {
    service.tell { $0.kit = .success(had) }
    let model = model()
    model.toggle("P1")
    await model.next()
    #expect(service.now.changed == [
      .init(id: "K1", kit: KitToSend(pieceIDs: ["P1"], audience: .runners), revision: 3)
    ])
    #expect(service.now.attached == [["R1", "key-1", "P1"]])
    #expect(attached.count == 1)
  }

  @Test func `a kit answered as it was sent is left alone`() async {
    let model = model()
    model.toggle("P1")
    await model.next()
    #expect(service.now.changed.isEmpty)
    #expect(attached.count == 1)
  }

  @Test func `a session that ends on the way sends the same kit again`() async {
    service.tell {
      $0.attach = .failure(ended)
      $0.during = { [service] in service.tell { $0.attach = .success("K1") } }
    }
    let model = model()
    model.toggle("P1")
    await model.next()
    let sent = ["R1", "key-1", "P1"]
    #expect(service.now.attached == [sent, sent])
    #expect(model.attaching.failure == nil)
    #expect(attached.count == 1)
  }

  // MARK: Picks changed after a lost answer

  /// Next was pressed with P1 picked, and the answer was lost.
  private func unanswered() async -> KitModel {
    service.tell { $0.attach = .failure(APIFailure.unreachable) }
    let model = model()
    model.toggle("P1")
    await model.next()
    service.tell { $0.attach = .success("K1") }
    return model
  }

  @Test func `the kit that landed gets the piece added since`() async {
    let model = await unanswered()
    service.tell {
      $0.options = [.success(.test(kitID: "K1"))]
      $0.kit = .success(.test(pieces: [.test("P1")]))
    }
    model.toggle("P2")
    await model.next()
    let changed = service.now.changed
    #expect(changed.map(\.id) == ["K1"])
    #expect(changed.map(\.kit) == [KitToSend(pieceIDs: ["P1", "P2"], audience: .runners)])
    #expect(changed.map(\.revision) == [3])
    #expect(service.now.attached == [["R1", "key-1", "P1"]])
    #expect(attached.count == 1)
  }

  @Test func `the kit that landed is seen by whoever is picked since`() async {
    let model = await unanswered()
    service.tell {
      $0.options = [.success(.test(kitID: "K1"))]
      $0.kit = .success(.test(pieces: [.test("P1")]))
    }
    model.share(with: .private)
    await model.next()
    #expect(service.now.changed.map(\.kit.audience) == [.private])
  }

  @Test func `a kit that never landed goes under a key of its own`() async {
    let model = await unanswered()
    service.tell {
      $0.options = [.success(.test())]
      $0.kit = .success(.test())
    }
    model.toggle("P2")
    await model.next()
    #expect(service.now.attached == [["R1", "key-1", "P1"], ["R1", "key-2", "P1", "P2"]])
    #expect(service.now.changed.isEmpty)
    #expect(attached.count == 1)
  }

  @Test func `the first try landing late does not win`() async {
    let model = await unanswered()
    service.tell {
      $0.options = [.success(.test())]
      $0.kit = .success(.test(pieces: [.test("P1")]))
    }
    model.toggle("P2")
    await model.next()
    #expect(service.now.changed.map(\.kit.pieceIDs) == [["P1", "P2"]])
  }

  @Test func `a changed kit that is tried again never goes under the first key`() async {
    let model = await unanswered()
    service.tell {
      $0.options = [.success(.test(kitID: "K1"))]
      $0.kit = .success(.test(pieces: [.test("P1")]))
      $0.change = .failure(APIFailure.unreachable)
    }
    model.toggle("P2")
    await model.next()
    service.tell { $0.change = .success(()) }
    await model.next()
    #expect(service.now.changed.last?.kit.pieceIDs == ["P1", "P2"])
    #expect(service.now.attached == [["R1", "key-1", "P1"]])
    #expect(attached.count == 1)
  }

  @Test func `picks changed and changed back are still compared`() async {
    let model = await unanswered()
    service.tell {
      $0.options = [.success(.test(kitID: "K1"))]
      $0.kit = .success(.test(pieces: [.test("P1")]))
      $0.change = .failure(APIFailure.unreachable)
    }
    model.toggle("P2")
    await model.next()
    #expect(model.attaching.failure?.canRetry == true)
    // That one landed too.
    service.tell {
      $0.kit = .success(.test(pieces: [.test("P1"), .test("P2")]))
      $0.change = .success(())
    }
    model.toggle("P2")
    await model.next()
    #expect(service.now.changed.last?.kit.pieceIDs == ["P1"])
    #expect(service.now.attached.count == 1)
    #expect(attached.count == 1)
  }
}

extension KitPiece {
  static func test(_ id: String) -> KitPiece {
    KitPiece(id: id, name: "Piece \(id)", category: "top", layer: nil)
  }
}
