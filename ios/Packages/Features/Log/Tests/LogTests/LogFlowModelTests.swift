import DialedAPI
import DialedDesignCore
import DialedDomain
import DialedPlatform
@testable import Log
import Testing

/// The flow, and the three steps as it opens them.
@MainActor
struct LogFlowModelTests {
  let service = ToldService()
  /// Still signed in, so what a session ended under is sent again at once.
  let drafts = Drafts { true }
  let gates = Tally()
  let owed: OwedAudiences
  let photos = ToldPhotos()

  init() {
    owed = .test(service)
  }

  func flow(_ run: ToldRun) -> LogFlowModel {
    LogFlowModel(
      source: run,
      context: LogContext(
        service: service, drafts: drafts, owed: owed, askGate: { [gates] in gates.add() },
        pause: { _ in try Task.checkCancellation() }
      ),
      makeKey: { "one-key" }, photos: photos.asked
    )
  }

  // MARK: Where a run opens

  @Test func `a run with no kit opens at what was worn`() async throws {
    service.tell { $0.options = [.success(.test())] }
    let run = ToldRun()
    let flow = flow(run)
    guard case .opening = flow.step else { Issue.record("not opening"); return }
    await flow.open()
    #expect(try kit(flow).options == .test())
    #expect(service.now.asked == ["options R1"])
    #expect(run.said == ["open"])
  }

  @Test func `a run with a kit opens at the verdict`() async throws {
    service.tell { $0.kit = .success(.test()) }
    let flow = flow(ToldRun(kitID: "K1"))
    await flow.open()
    #expect(try verdict(flow).kit == .test())
    #expect(service.now.asked == ["kit K1"])
  }

  @Test func `the verdict opens with what is known beside it`() async throws {
    service.tell {
      $0.kit = .success(.test())
      $0.record = BandRecord(pieces: [:], tags: [:])
      $0.counts = [.dialed: 5]
      $0.isCounted = .success(false)
      $0.isConfirmed = .success(false)
    }
    let known = flow(ToldRun(kitID: "K1"))
    await known.open()
    let model = try verdict(known)
    #expect(model.history == nil)
    #expect(model.canShare)
    await model.start()
    #expect(model.history?.counts.shown.contains("5 dialed") == true)
    #expect(!model.canShare)
    #expect(model.totals == .leftOut)
  }

  @Test func `a run with no weather opens at the verdict with no history`() async throws {
    service.tell {
      $0.kit = .success(.test(conditions: nil))
      $0.counts = [.dialed: 5]
    }
    let flow = flow(ToldRun(kitID: "K1"))
    await flow.open()
    let model = try verdict(flow)
    await model.start()
    #expect(model.history == nil)
  }

  @Test func `a run whose kit was put on elsewhere opens at the verdict`() async throws {
    service.tell {
      $0.options = [.success(.test(kitID: "K7"))]
      $0.kit = .success(.test())
    }
    let run = ToldRun()
    let flow = flow(run)
    await flow.open()
    _ = try verdict(flow)
    #expect(service.now.asked == ["options R1", "kit K7"])
    #expect(run.said == ["open", "attached K7"])
  }

  @Test(arguments: [
    Refusal(APIFailure.unreachable, "Your connection dropped."),
    Refusal(refused("INTERNAL"), "Our end failed. Try again in a moment."),
    Refusal(APIFailure.unreadable(status: 502), "Our end failed. Try again in a moment."),
    Refusal(refused("CONFLICT"), "This changed since you loaded it."),
    Refusal(
      RunRefusal.conflict,
      "This run can't be logged. It may have been deleted, or belong to another account.",
      canRetry: false
    ),
    Refusal(
      RunRefusal.dailyLimit(12), "That's 12 runs today. You can log more tomorrow.",
      canRetry: false
    )
  ])
  func `a run that will not open says why`(_ refusal: Refusal) async throws {
    let run = ToldRun()
    run.tell { $0.run = .failure(refusal.error) }
    let flow = flow(run)
    await flow.open()
    let failure = try stopped(flow)
    #expect(failure.cause == refusal.cause)
    #expect(failure.canRetry == refusal.canRetry)
    #expect(flow.failures == 1)
    #expect(gates.count == 0)
  }

  @Test func `a run that is not on the server cannot be logged`() async throws {
    service.tell { $0.options = [.failure(refused("NOT_FOUND"))] }
    let flow = flow(ToldRun())
    await flow.open()
    #expect(try !stopped(flow).canRetry)
  }

  @Test func `a run with nothing left to log ends the flow`() async {
    let run = ToldRun()
    run.tell { $0.run = .success(nil) }
    let flow = flow(run)
    await flow.open()
    guard case .finished = flow.step else { Issue.record("it stayed"); return }
    #expect(flow.step.screen == .attachKit)
    #expect(flow.closeQuestion == nil)
    #expect(service.now.asked.isEmpty)
  }

  @Test func `trying again opens it`() async throws {
    let flow = flow(ToldRun())
    await flow.open()
    _ = try stopped(flow)
    service.tell { $0.options = [.success(.test())] }
    await flow.open()
    _ = try kit(flow)
  }

  @Test(arguments: ["TERMS_NOT_ACCEPTED", "ACCOUNT_LEAVING"])
  func `an unfinished account is the root's to answer`(code: String) async {
    service.tell { $0.options = [.failure(refused(code))] }
    await flow(ToldRun()).open()
    #expect(gates.count == 1)
  }

  @Test func `a second open while one is on its way asks nothing`() async {
    let run = ToldRun()
    let flow = flow(run)
    run.tell { $0.during = { await flow.open() } }
    await flow.open()
    #expect(run.said == ["open"])
  }

  @Test func `a flow that was closed says nothing`() async {
    let run = ToldRun()
    run.tell { $0.run = .failure(CancellationError()) }
    let flow = flow(run)
    await flow.open()
    guard case .opening = flow.step else { Issue.record("it moved"); return }
    #expect(flow.failures == 0)
  }
}

extension LogFlowModelTests {
  @Test func `coming back to a step keeps what was answered on it`() async throws {
    service.tell {
      $0.options = [.success(.test())]
      $0.kit = .success(.test())
    }
    let run = ToldRun()
    let flow = flow(run)
    await flow.start()
    let picker = try kit(flow)
    picker.toggle("P1")
    await flow.start()
    #expect(try kit(flow) === picker)
    #expect(picker.picked == ["P1"])
    await picker.next()
    let step = try verdict(flow)
    step.choose(.dialed)
    await flow.start()
    #expect(try verdict(flow) === step)
    #expect(step.answer.verdict == .dialed)
    #expect(run.said == ["open", "attached K1"])
  }

  @Test func `a flow that went away while it opened opens when it is back`() async throws {
    service.tell { $0.options = [.success(.test())] }
    let run = ToldRun()
    run.tell { $0.run = .failure(CancellationError()) }
    let flow = flow(run)
    await flow.start()
    run.tell { $0.run = .success(ToldRun.run(id: "R1")) }
    await flow.start()
    _ = try kit(flow)
  }
}

extension LogFlowModelTests {
  // MARK: From one step to the next

  @Test func `a kit that is on goes to the verdict, then to nothing left`() async throws {
    service.tell {
      $0.options = [.success(.test())]
      $0.kit = .success(.test())
    }
    let run = ToldRun()
    let flow = flow(run)
    await flow.open()
    let step = try kit(flow)
    step.toggle("P1")
    await step.next()
    let verdict = try verdict(flow)
    verdict.choose(.dialed)
    await verdict.save()
    #expect(run.said == ["open", "attached K1", "saved"])
    #expect(service.now.attached == [["R1", "one-key", "P1"]])
  }

  /// The screen says what is on the server, whatever was sent.
  @Test func `the verdict shows who sees the kit now, not who was picked`() async throws {
    service.tell {
      $0.options = [.success(.test())]
      $0.isConfirmed = .success(true)
      $0.kit = .success(.test(answer: KitAnswer(audience: .world)))
    }
    let flow = flow(ToldRun())
    await flow.open()
    let step = try kit(flow)
    step.share(with: .private)
    step.toggle("P1")
    await step.next()
    #expect(service.now.audiences == [.private])
    #expect(try verdict(flow).audience == .world)
  }

  @Test func `the kit opens with what is known of the runner beside it`() async throws {
    service.tell {
      $0.options = [.success(.test(audience: .world))]
      $0.isConfirmed = .success(true)
      $0.isCounted = .success(false)
    }
    let known = flow(ToldRun())
    await known.open()
    let step = try kit(known)
    #expect(step.audience == .world)
    #expect(step.totals == .leftOut)
    service.tell { $0.isConfirmed = .success(false) }
    let unconfirmed = flow(ToldRun())
    await unconfirmed.open()
    #expect(try kit(unconfirmed).audience == .private)
  }

  @Test func `a kit that is on stays on when the verdict will not open`() async throws {
    service.tell { $0.options = [.success(.test())] }
    let run = ToldRun()
    run.whenAttached { [service] in
      service.tell { $0.kit = .failure(APIFailure.unreachable) }
    }
    let flow = flow(run)
    await flow.open()
    let step = try kit(flow)
    step.toggle("P1")
    await step.next()
    #expect(try stopped(flow).cause == "Your connection dropped.")
    #expect(step.attaching.failure == nil)
    #expect(run.said == ["open", "attached K1"])
  }

  @Test func `a flow closed while the verdict opens says nothing`() async throws {
    service.tell { $0.options = [.success(.test())] }
    let run = ToldRun()
    run.whenAttached { [service] in
      service.tell { $0.kit = .failure(CancellationError()) }
    }
    let flow = flow(run)
    await flow.open()
    let picker = try kit(flow)
    picker.toggle("P1")
    await picker.next()
    _ = try kit(flow)
    #expect(flow.failures == 0)
  }

  // MARK: Closing

  @Test func `closing asks only where something would be lost`() async throws {
    let run = ToldRun(id: nil)
    let flow = flow(run)
    #expect(flow.closeQuestion == nil)
    #expect(flow.step.screen == .attachKit)
    await flow.open()
    let distance = try distance(flow)
    #expect(flow.step.screen == .runDistance)
    #expect(flow.closeQuestion == nil)
    distance.typed = "4"
    #expect(flow.closeQuestion?.text == "Discard what you typed?")
    service.tell {
      $0.options = [.success(.test())]
      $0.kit = .success(.test())
    }
    await distance.submit()
    let kit = try kit(flow)
    #expect(flow.step.screen == .attachKit)
    #expect(flow.closeQuestion == nil)
    kit.toggle("P1")
    #expect(flow.closeQuestion?.text == "Discard your picks?")
    let whileTheVerdictOpens = Asked()
    run.whenAttached { await whileTheVerdictOpens.take(flow.closeQuestion) }
    await kit.next()
    #expect(whileTheVerdictOpens.questions == [nil])
    let verdict = try verdict(flow)
    #expect(flow.step.screen == .verdict)
    #expect(flow.closeQuestion == nil)
    verdict.choose(.dialed)
    #expect(flow.closeQuestion?.text == "Discard your answers?")
    await verdict.save()
    #expect(flow.closeQuestion == nil)
  }

  // MARK: Reading a step

  func kit(_ flow: LogFlowModel) throws -> KitModel {
    guard case let .kit(model) = flow.step else { throw WrongStep() }
    return model
  }

  func verdict(_ flow: LogFlowModel) throws -> VerdictModel {
    guard case let .verdict(model) = flow.step else { throw WrongStep() }
    return model
  }

  func distance(_ flow: LogFlowModel) throws -> DistanceModel {
    guard case let .distance(model) = flow.step else { throw WrongStep() }
    return model
  }

  func stopped(_ flow: LogFlowModel) throws -> LogFailure {
    guard case let .stopped(failure) = flow.step else { throw WrongStep() }
    return failure
  }
}

struct WrongStep: Error {}

/// What Close would have asked, each time it was looked at.
@MainActor
final class Asked {
  private(set) var questions: [CloseQuestion?] = []

  func take(_ question: CloseQuestion?) {
    questions.append(question)
  }
}

/// An error a run is refused with, and what the runner is told of it.
struct Refusal: Sendable {
  let error: any Error
  let cause: String
  let canRetry: Bool

  init(_ error: any Error, _ cause: String, canRetry: Bool = true) {
    self.error = error
    self.cause = cause
    self.canRetry = canRetry
  }
}
