import DialedAPI
import DialedDesignCore
import DialedDomain
import DialedPlatform
import Log
import Testing

/// The step that asks how far a run went.
extension LogFlowModelTests {
  @Test(arguments: [("6.2", 9978), ("6,2", 9978), (" 3", 4828)])
  func `a run with no distance is sent with the one typed`(typed: String, metres: Int) async throws {
    service.tell { $0.options = [.success(.test())] }
    let run = ToldRun(id: nil)
    let flow = flow(run)
    await flow.open()
    let step = try distance(flow)
    #expect(step.run == ToldRun.run(id: nil))
    #expect(step.field.label == "Distance (mi)")
    step.typed = typed
    await step.submit()
    #expect(run.said == ["open", "send \(metres)"])
    #expect(!step.form.isSending)
    _ = try kit(flow)
  }

  @Test func `a session that ends on the way sends the distance again, and goes on`() async throws {
    service.tell { $0.options = [.failure(ended), .success(.test())] }
    let run = ToldRun(id: nil)
    let flow = flow(run)
    await flow.open()
    let step = try distance(flow)
    step.typed = "4"
    run.tell {
      $0.send = .failure(ended)
      $0.during = { [run] in run.tell { $0.send = .success("R1") } }
    }
    await step.submit()
    #expect(run.said == ["open", "send 6437", "send 6437"])
    #expect(service.now.asked == ["options R1", "options R1"])
    _ = try kit(flow)
  }

  @Test(arguments: ["", "0", "-3", "far", "99999999"])
  func `a distance that is not one is asked for again`(typed: String) async throws {
    let run = ToldRun(id: nil)
    let flow = flow(run)
    await flow.open()
    let step = try distance(flow)
    step.typed = typed
    await step.submit()
    #expect(step.form.messages == [.miles: "How far did you go?"])
    #expect(run.said == ["open"])
    step.typed = "4"
    #expect(step.form.messages.isEmpty)
  }

  @Test func `the field says so when it is left with no distance in it`() async throws {
    service.tell { $0.units = Units(temperature: .celsius, distance: .kilometres) }
    let flow = flow(ToldRun(id: nil))
    await flow.open()
    let step = try distance(flow)
    #expect(step.field.label == "Distance (km)")
    step.leaveField()
    #expect(step.form.messages.isEmpty)
    step.typed = "0"
    step.leaveField()
    #expect(step.form.messages == [.kilometres: "How far did you go?"])
    step.typed = "5"
    step.leaveField()
    #expect(step.form.messages.isEmpty)
  }

  @Test func `a run that would not send keeps the distance`() async throws {
    let run = ToldRun(id: nil)
    run.tell { $0.send = .failure(APIFailure.unreachable) }
    let step = try await opened(run)
    step.typed = "4"
    await step.submit()
    #expect(step.form.failure == "Your connection dropped.")
    #expect(step.typed == "4")
    run.tell { $0.send = .failure(CancellationError()) }
    await step.submit()
    #expect(step.form.failure == nil)
    #expect(!step.form.isSending)
  }

  @Test func `a run refused for good takes the form's place`() async throws {
    let run = ToldRun(id: nil)
    run.tell { $0.send = .failure(RunRefusal.conflict) }
    let flow = flow(run)
    await flow.open()
    let step = try distance(flow)
    step.typed = "4"
    await step.submit()
    #expect(try !stopped(flow).canRetry)
    #expect(flow.failures == 1)
    #expect(step.form.failure == nil)
    #expect(!step.form.isSending)
  }

  @Test func `a run that got its verdict while the distance was typed ends the flow`() async throws {
    let run = ToldRun(id: nil)
    run.tell { $0.send = .success(nil) }
    let flow = flow(run)
    await flow.open()
    let step = try distance(flow)
    step.typed = "4"
    await step.submit()
    guard case .finished = flow.step else { Issue.record("it stayed"); return }
  }

  @Test func `a distance is sent once`() async throws {
    let run = ToldRun(id: nil)
    let step = try await opened(run)
    step.typed = "4"
    run.tell { $0.during = { await step.submit() } }
    await step.submit()
    #expect(run.said == ["open", "send 6437"])
  }

  private func opened(_ run: ToldRun) async throws -> DistanceModel {
    let flow = flow(run)
    await flow.open()
    return try distance(flow)
  }
}
