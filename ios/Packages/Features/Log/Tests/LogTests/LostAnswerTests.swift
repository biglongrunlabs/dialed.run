import DialedAPI
import DialedDesignCore
import DialedDomain
import Foundation
@testable import Log
import Testing

extension KitModelTests {
  // MARK: A try whose answer was lost

  @Test(arguments: [
    APIFailure.unreachable, .unreadable(status: 502), refused("INTERNAL"),
    refused("UPSTREAM_UNAVAILABLE")
  ])
  func `it is not said that nothing was saved where it may have been`(lost: APIFailure) async {
    service.tell { $0.attach = .failure(lost) }
    let model = model()
    #expect(!model.mayBeSaved)
    model.toggle("P1")
    await model.next()
    #expect(model.mayBeSaved)
    #expect(model.owed == nil)
    // It may still have been, whatever a later try is told.
    service.tell { $0.attach = .failure(refused("FORBIDDEN")) }
    await model.next()
    #expect(model.mayBeSaved)
  }

  @Test(arguments: [APIFailure.locked, refused("CONFLICT"), refused("FORBIDDEN")])
  func `a refusal saved nothing`(refusal: APIFailure) async {
    service.tell { $0.attach = .failure(refusal) }
    let model = model()
    model.toggle("P1")
    await model.next()
    #expect(model.attaching.failure != nil)
    #expect(!model.mayBeSaved)
    model.share(with: .private)
    #expect(model.owed == nil)
  }

  @Test func `a kit that did not leave, as the sign-in had changed, saved nothing`() async {
    service.tell {
      $0.attach = .failure(SignInChanged())
      $0.during = { [service] in service.tell { $0.attach = .failure(refused("FORBIDDEN")) } }
    }
    let model = model()
    model.toggle("P1")
    await model.next()
    #expect(service.now.attached.count == 2)
    #expect(!model.mayBeSaved)
  }

  @Test func `a kit that is on, and could not be read back, may be saved`() async {
    service.tell { $0.kit = .failure(refused("NOT_FOUND")) }
    let model = model()
    model.toggle("P1")
    await model.next()
    #expect(model.mayBeSaved)
  }

  @Test func `a narrower choice since is owed, until it is sent or taken back`() async {
    service.tell { $0.attach = .failure(APIFailure.unreachable) }
    let model = model()
    model.toggle("P1")
    await model.next()
    model.share(with: .private)
    #expect(model.owed == .private)
    model.share(with: .runners)
    #expect(model.owed == nil)
    model.share(with: .private)
    await model.next()
    #expect(model.owed == .private)
    service.tell {
      $0.attach = .success("K1")
      $0.options = [.success(.test())]
    }
    await model.next()
    #expect(model.owed == nil)
    #expect(!model.mayBeSaved)
    #expect(attached.count == 1)
  }

  // MARK: A kit from elsewhere

  @Test func `a kit from elsewhere is seen by no more than were picked here`() async {
    service.tell {
      $0.kit = .success(.test(answer: KitAnswer(audience: .world), pieces: [.test("P2")]))
    }
    let model = model()
    model.share(with: .private)
    model.toggle("P1")
    await model.next()
    #expect(service.now.changed == [
      .init(id: "K1", kit: KitToSend(pieceIDs: ["P2"], audience: .private), revision: 3)
    ])
    #expect(attached.count == 1)
  }

  @Test func `a kit that came between two tries stays as it is`() async {
    service.tell { $0.attach = .failure(APIFailure.unreachable) }
    let model = model()
    model.toggle("P1")
    await model.next()
    service.tell {
      $0.options = [.success(.test(kitID: "K1"))]
      $0.kit = .success(.test(answer: KitAnswer(audience: .private), pieces: [.test("P1")]))
    }
    model.toggle("P2")
    await model.next()
    #expect(service.now.changed.isEmpty)
    #expect(attached.count == 1)
  }

  @Test func `one narrowed from here meanwhile still takes the picks`() async {
    service.tell { $0.attach = .failure(APIFailure.unreachable) }
    let model = model()
    model.toggle("P1")
    await model.next()
    model.share(with: .private)
    model.toggle("P2")
    service.tell {
      $0.options = [.success(.test(kitID: "K1"))]
      $0.kit = .success(.test(answer: KitAnswer(audience: .private), pieces: [.test("P1")]))
    }
    await model.next()
    #expect(service.now.changed.map(\.kit) == [KitToSend(pieceIDs: ["P1", "P2"], audience: .private)])
  }

  @Test func `the audience shown does not move while the weather is waited for`() async {
    service.tell { $0.options = [.success(.test(audience: .world))] }
    let model = model(.test(conditions: nil, isWeatherPending: true, audience: .private))
    await model.start()
    #expect(model.audience == .private)
  }
}

extension VerdictModelTests {
  @Test func `a verdict whose answer was lost may be saved`() async {
    service.tell { $0.submit = .failure(APIFailure.unreachable) }
    let model = model()
    model.choose(.dialed)
    await model.save()
    #expect(model.mayBeSaved)
    #expect(model.owed == nil)
    model.share(with: .private)
    #expect(model.owed == .private)
    service.tell { $0.submit = .success(()) }
    await model.save()
    #expect(!model.mayBeSaved)
    #expect(model.owed == nil)
  }

  @Test func `a verdict sent narrower than its kit is owed until it is answered`() async {
    service.tell { $0.submit = .failure(APIFailure.unreachable) }
    let model = model()
    model.choose(.dialed)
    model.share(with: .private)
    #expect(model.owed == nil)
    await model.save()
    #expect(model.owed == .private)
  }

  @Test func `a verdict that was refused is not saved`() async {
    service.tell { $0.submit = .failure(refused("FORBIDDEN")) }
    let model = model()
    model.choose(.dialed)
    model.share(with: .private)
    await model.save()
    #expect(!model.mayBeSaved)
    #expect(model.owed == nil)
  }

  @Test func `a verdict that did not leave, as the sign-in had changed, is not saved`() async {
    service.tell {
      $0.submit = .failure(SignInChanged())
      $0.during = { [service] in service.tell { $0.submit = .failure(refused("FORBIDDEN")) } }
    }
    let model = model()
    model.choose(.dialed)
    await model.save()
    #expect(service.now.submitted.count == 2)
    #expect(!model.mayBeSaved)
  }

  // MARK: Changed elsewhere, for fewer to see

  @Test func `fewer than are shown is shown first, and sent only when asked again`() async {
    service.tell {
      $0.submit = .failure(refused("CONFLICT"))
      $0.kit = .success(.test(answer: KitAnswer(audience: .private), revision: 8))
    }
    let model = model()
    model.choose(.dialed)
    await model.save()
    #expect(model.audience == .private)
    #expect(model.saving.failure?.cause == "This changed since you loaded it. It's now Private.")
    #expect(model.saving.failure?.canRetry == true)
    service.tell { $0.submit = .success(()) }
    await model.save()
    #expect(service.now.submitted.map(\.audience) == [.runners, .private])
    #expect(service.now.submitted.map(\.revision) == [3, 8])
    #expect(model.isNoted)
  }

  @Test func `a kit that could not be read again is read before anything is sent`() async {
    service.tell {
      $0.submit = .failure(refused("CONFLICT"))
      $0.kit = .failure(APIFailure.unreachable)
    }
    let model = model()
    model.choose(.dialed)
    await model.save()
    #expect(model.saving.failure?.cause == "This changed since you loaded it.")
    service.tell {
      $0.submit = .success(())
      $0.kit = .success(.test(answer: KitAnswer(audience: .private), revision: 8))
    }
    await model.save()
    #expect(service.now.submitted.count == 1)
    #expect(!model.isNoted)
    #expect(model.saving.failure?.cause == "This changed since you loaded it. It's now Private.")
    model.share(with: .runners)
    await model.save()
    #expect(service.now.submitted.map(\.audience) == [.runners, .runners])
    #expect(model.isNoted)
  }

  @Test func `who sees it is decided when Log it is pressed`() async {
    let model = model(beside: .init(sharing: .init(email: .unconfirmed)))
    // The session is over, and the email is confirmed before it is sent again.
    service.tell {
      $0.submit = .failure(ended)
      $0.isConfirmed = .success(true)
      $0.during = { [service] in
        await model.reload()
        service.tell { $0.submit = .success(()) }
      }
    }
    model.choose(.dialed)
    await model.save()
    #expect(model.canShare)
    #expect(service.now.submitted.map(\.audience) == [.private, .private])
  }
}

extension LogFlowModelTests {
  @Test func `closing says what may be saved, and who will see it`() async throws {
    service.tell {
      $0.options = [.success(.test())]
      $0.attach = .failure(APIFailure.unreachable)
    }
    let flow = flow(ToldRun())
    await flow.open()
    let step = try kit(flow)
    step.toggle("P1")
    #expect(flow.closeQuestion?.button.text == "Discard")
    #expect(flow.closeQuestion?.note == nil)
    await step.next()
    #expect(flow.closeQuestion?.text == "This may already be saved. Close anyway?")
    #expect(flow.closeQuestion?.note == nil)
    #expect(flow.closeQuestion?.button.text == "Close")
    step.share(with: .private)
    #expect(flow.closeQuestion?.note == "If it did save, we'll change it to Private when you're back online.")
  }

  @Test func `closing a verdict that may be saved says so too`() async throws {
    service.tell {
      $0.kit = .success(.test(answer: KitAnswer(audience: .world)))
      $0.submit = .failure(APIFailure.unreachable)
    }
    let flow = flow(ToldRun(kitID: "K1"))
    await flow.open()
    let step = try verdict(flow)
    step.choose(.dialed)
    step.share(with: .runners)
    await step.save()
    #expect(flow.closeQuestion?.text == "This may already be saved. Close anyway?")
    #expect(flow.closeQuestion?.note == "If it did save, we'll change it to Shared when you're back online.")
  }

  @Test func `a run opens on the choice that was owed, and its verdict settles it`() async throws {
    let kept = owed
    kept.choose(.private, at: .run("R1"), tried: [.runners])
    service.tell {
      $0.options = [.success(.test(kitID: "K1"))]
      $0.kit = .success(.test())
    }
    let flow = flow(ToldRun())
    await flow.open()
    #expect(service.now.changed.map(\.kit.audience) == [.private])
    // The read that follows is still behind it.
    let step = try verdict(flow)
    #expect(step.audience == .private)
    #expect(flow.closeQuestion == nil)
    step.choose(.dialed)
    await step.save()
    #expect(service.now.submitted.map(\.audience) == [.private])
    #expect(step.owed == nil)
    #expect(kept.audience(at: .run("R1")) == nil)
  }

  @Test func `a kit starts on the choice that is owed, which can be taken back and made again`() async throws {
    owed.choose(.private, at: .run("R1"), tried: [.runners])
    service.tell { $0.options = [.success(.test())] }
    let flow = flow(ToldRun())
    await flow.open()
    let step = try kit(flow)
    #expect(step.audience == .private)
    step.share(with: .runners)
    #expect(step.owed == nil)
    step.share(with: .private)
    #expect(step.owed == .private)
  }

  @Test func `a default narrower than what is owed stays`() async throws {
    owed.choose(.runners, at: .run("R1"), tried: [.world])
    service.tell { $0.options = [.success(.test(audience: .private))] }
    let flow = flow(ToldRun())
    await flow.open()
    let step = try kit(flow)
    #expect(step.audience == .private)
    // The earlier try lands before this one, and is not left as it is.
    service.tell {
      $0.kit = .success(.test(answer: KitAnswer(audience: .world), pieces: [.test("P2")]))
    }
    step.toggle("P1")
    await step.next()
    #expect(service.now.changed.map(\.kit) == [KitToSend(pieceIDs: ["P2"], audience: .private)])
  }

  @Test func `closing while a kit is on its way does not say it is lost`() async throws {
    service.tell { $0.options = [.success(.test())] }
    let flow = flow(ToldRun())
    await flow.open()
    let step = try kit(flow)
    step.toggle("P1")
    let asked = Asked()
    service.tell {
      $0.attach = .failure(refused("FORBIDDEN"))
      $0.during = { await asked.take(flow.closeQuestion) }
    }
    await step.next()
    #expect(asked.questions.map { $0?.text } == ["This may already be saved. Close anyway?"])
    #expect(flow.closeQuestion?.text == "Discard your picks?")
  }

  @Test func `closing while a verdict is on its way does not say it is lost`() async throws {
    service.tell { $0.kit = .success(.test()) }
    let flow = flow(ToldRun(kitID: "K1"))
    await flow.open()
    let step = try verdict(flow)
    step.choose(.dialed)
    let asked = Asked()
    service.tell {
      $0.submit = .failure(refused("FORBIDDEN"))
      $0.during = { await asked.take(flow.closeQuestion) }
    }
    await step.save()
    #expect(asked.questions.map { $0?.text } == ["This may already be saved. Close anyway?"])
    #expect(flow.closeQuestion?.text == "Discard your answers?")
  }
}
