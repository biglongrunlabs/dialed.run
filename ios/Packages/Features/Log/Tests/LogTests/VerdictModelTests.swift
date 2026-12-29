import DialedAPI
import DialedDesignCore
import DialedDomain
import Foundation
@testable import Log
import Testing

@MainActor
struct VerdictModelTests {
  static let beside = VerdictModel.Beside(
    record: BandRecord(
      pieces: ["P1": .init(runs: 4, dialed: 1, colder: 3, warmer: 0)], tags: [.chafed: 2]
    ),
    counts: [.wayCold: 1, .bitCold: 1, .dialed: 5], sharing: .init(totals: .counted)
  )

  let service = ToldService()
  let drafts = Drafts { true }
  let gates = Tally()
  let saved = Tally()
  let whenSaved = Moment()

  func model(
    _ kit: Kit = .test(), beside: VerdictModel.Beside = Self.beside
  ) -> VerdictModel {
    VerdictModel(
      kit: kit, beside: beside,
      context: LogContext(
        service: service, drafts: drafts,
        askGate: { [gates] in gates.add() }, pause: { _ in }
      ),
      onSaved: { [saved, whenSaved] in
        saved.add()
        whenSaved.look()
      }
    )
  }

  // MARK: What is sent

  @Test func `the whole answer is sent, with the state it was read in`() async {
    let model = model()
    #expect(model.units == .init(temperature: .fahrenheit, distance: .miles))
    model.choose(.bitCold)
    model.toggle(.flag(pieceID: "P1", .notEnough))
    model.toggle(.tag(.handsCold))
    model.toggle(.sleevesDamp)
    model.pick(.race)
    model.share(with: .world)
    await model.save()
    #expect(service.now.submitted == [VerdictToSend(
      verdict: .bitCold, audience: .world, tags: [.handsCold, .sleevesDamp],
      flags: [.init(pieceID: "P1", flag: .notEnough), .init(pieceID: "P2", flag: nil)],
      effort: .race, revision: 3
    )])
    #expect(model.isNoted)
    #expect(saved.count == 1)
  }

  @Test func `logging it with no verdict asks for one`() async {
    let model = model()
    await model.save()
    #expect(model.needsAVerdict)
    #expect(model.asks == 1)
    #expect(service.now.submitted.isEmpty)
    model.choose(.dialed)
    #expect(!model.needsAVerdict)
  }

  @Test func `an effort only the watch rated is not sent`() async {
    let answer = KitAnswer(verdict: .dialed, effort: .steady, audience: .private)
    let model = model(.test(answer: answer, watchRating: 6))
    #expect(model.watchRating == 6)
    #expect(model.answer.effort == .steady)
    await model.save()
    #expect(service.now.submitted.map(\.effort) == [nil])
  }

  @Test func `an effort the runner picks is theirs, not the watch's`() {
    let model = model(.test(watchRating: 6))
    model.pick(.easy)
    #expect(model.watchRating == nil)
  }

  // MARK: Anything specific

  @Test func `the answers offered follow the verdict, and what is chosen stays`() {
    let model = model()
    #expect(model.chips.first == .tag(.chafed))
    model.choose(.wayCold)
    let flag = Chip.flag(pieceID: "P1", .notEnough)
    #expect(model.chips.first == flag)
    #expect(!model.isChosen(flag))
    model.toggle(flag)
    model.toggle(.tag(.chafed))
    model.choose(.wayWarm)
    #expect(model.chips.prefix(2) == [flag, .tag(.chafed)])
    #expect(model.isChosen(flag))
    #expect(model.isChosen(.tag(.chafed)))
    model.toggle(flag)
    model.toggle(.tag(.chafed))
    #expect(model.answer.flags.isEmpty)
    #expect(model.answer.tags.isEmpty)
  }

  @Test func `with no history the answers are the plain tags`() {
    #expect(model(beside: .init()).chips.count == 5)
  }

  // MARK: The band

  @Test func `the history is what came before, and this run once it is saved`() async {
    let model = model()
    #expect(model.history?.counts == Forms(
      shown: "[32–41°] · 2 cold · 5 dialed · 0 warm",
      said: "32 to 41 degrees, 2 cold, 5 dialed, 0 warm"
    ))
    #expect(model.history?.none == nil)
    model.choose(.dialed)
    #expect(model.history?.counts.shown.contains("5 dialed") == true)
    await model.save()
    #expect(model.history?.counts.shown.contains("6 dialed") == true)
  }

  @Test func `the first run called so counts from none`() async {
    let model = model(beside: .init(counts: [:]))
    model.choose(.dialed)
    await model.save()
    #expect(model.history?.counts.shown.contains("1 dialed") == true)
  }

  @Test func `a run judged into another band is not added to this one`() async {
    let model = model()
    model.choose(.wayCold)
    await model.save()
    #expect(model.history?.counts.shown.contains("2 cold") == true)
  }

  @Test func `a band with no runs says so`() {
    #expect(model(beside: .init(counts: [:])).history?.none == Forms(
      shown: "No runs in this band yet.", said: "No runs in 32 to 41 degrees yet."
    ))
  }

  @Test func `with no weather, or no counts, there is no history`() {
    #expect(model(.test(conditions: nil)).history == nil)
    #expect(model(beside: .init()).history == nil)
  }

  // MARK: What is known beside the kit

  private func tellAllOfIt() {
    service.tell {
      $0.record = Self.beside.record
      $0.counts = Self.beside.counts
      $0.isCounted = .success(true)
      $0.isConfirmed = .success(false)
    }
  }

  @Test func `it comes after the verdict can be given`() async {
    tellAllOfIt()
    let model = model(beside: .init())
    #expect(model.history == nil)
    #expect(model.chips.first != .tag(.chafed))
    await model.start()
    #expect(model.history != nil)
    #expect(model.chips.first == .tag(.chafed))
    #expect(model.totals == .counted)
    #expect(!model.canShare)
  }

  @Test func `it is read once`() async {
    tellAllOfIt()
    let model = model(beside: .init())
    await model.start()
    service.tell { $0.counts = [:] }
    await model.start()
    #expect(model.history?.none == nil)
  }

  @Test func `a read the screen went away in is made again`() async {
    tellAllOfIt()
    let model = model(beside: .init())
    let reading = Task { await model.start() }
    reading.cancel()
    await reading.value
    #expect(model.history == nil)
    await model.start()
    #expect(model.history != nil)
  }

  @Test func `the answers offered stay where they are once one is given`() async {
    tellAllOfIt()
    let model = model(beside: .init())
    model.choose(.dialed)
    let offered = model.chips
    await model.start()
    #expect(model.chips == offered)
    #expect(model.history != nil)
  }

  // MARK: Who sees it

  @Test func `a runner with no confirmed email shares nothing`() async {
    let model = model(beside: .init(sharing: .init(email: .unconfirmed)))
    #expect(!model.canShare)
    #expect(model.audience == .private)
    model.share(with: .world)
    #expect(model.page == .confirmEmail)
    model.choose(.dialed)
    await model.save()
    #expect(service.now.submitted.map(\.audience) == [.private])
  }

  @Test func `confirming it on the web gives the choice back`() async {
    let model = model(beside: .init(sharing: .init(email: .unconfirmed)))
    await model.reload()
    #expect(!model.canShare)
    #expect(model.totals == .unknown)
    service.tell {
      $0.isConfirmed = .success(true)
      $0.isCounted = .success(false)
    }
    await model.reload()
    #expect(model.canShare)
    #expect(model.audience == .runners)
    #expect(model.totals == .leftOut)
    service.tell { $0.isCounted = .success(true) }
    await model.reload()
    #expect(model.totals == .counted)
  }

  @Test func `the link opens where runs are counted`() {
    let model = model()
    #expect(model.totals == .counted)
    model.changeCounting()
    #expect(model.page == .countInTotals)
  }

  @Test func `a server that says the email is not confirmed is believed`() async {
    service.tell { $0.submit = .failure(refused("EMAIL_UNCONFIRMED")) }
    let model = model()
    model.choose(.dialed)
    await model.save()
    #expect(!model.canShare)
    #expect(model.saving.failure != nil)
  }
}

extension VerdictModelTests {
  // MARK: What stops it

  @Test func `a save that failed keeps every answer, and is sent again`() async {
    service.tell { $0.submit = .failure(APIFailure.unreachable) }
    let model = model()
    model.choose(.bitWarm)
    model.toggle(.chafed)
    let answer = model.answer
    await model.save()
    #expect(model.saving.failure?.cause == "Your connection dropped.")
    #expect(model.answer == answer)
    #expect(!model.isNoted)
    #expect(saved.count == 0)
    service.tell { $0.submit = .success(()) }
    await model.save()
    #expect(model.isNoted)
    let sent = service.now.submitted
    #expect(sent.count == 2)
    #expect(sent.first == sent.last)
  }

  @Test func `a kit that changed elsewhere is sent again over what is there now`() async {
    service.tell {
      $0.submit = .failure(refused("CONFLICT"))
      $0.kit = .success(.test(revision: 8))
    }
    let model = model()
    model.choose(.dialed)
    await model.save()
    #expect(model.saving.failure?.cause == "This changed since you loaded it.")
    #expect(service.now.asked.isEmpty)
    service.tell { $0.submit = .success(()) }
    await model.save()
    #expect(service.now.submitted.map(\.revision) == [3, 8])
    #expect(model.answer.verdict == .dialed)
    #expect(model.isNoted)
  }

  @Test func `a session that ends on the way sends the same answer again`() async {
    service.tell {
      $0.submit = .failure(ended)
      $0.during = { [service] in service.tell { $0.submit = .success(()) } }
    }
    let model = model()
    model.choose(.bitWarm)
    await model.save()
    #expect(service.now.submitted.map(\.verdict) == [.bitWarm, .bitWarm])
    #expect(model.isNoted)
  }

  @Test func `it is sent once`() async {
    let model = model()
    model.choose(.dialed)
    service.tell { $0.during = { await model.save() } }
    await model.save()
    #expect(service.now.submitted.count == 1)
  }

  @Test func `an unfinished account is the root's to answer`() async {
    service.tell { $0.submit = .failure(refused("ACCOUNT_LEAVING")) }
    let model = model()
    model.choose(.dialed)
    await model.save()
    #expect(gates.count == 1)
  }

  @Test func `a screen that has gone says nothing failed`() async {
    service.tell { $0.submit = .failure(CancellationError()) }
    let model = model()
    model.choose(.dialed)
    await model.save()
    #expect(model.saving.failure == nil)
    #expect(!model.saving.isSending)
    #expect(!model.isNoted)
  }

  @Test func `what is on its way cannot be changed`() async {
    let model = model()
    model.choose(.dialed)
    let answer = model.answer
    service.tell {
      $0.submit = .failure(APIFailure.unreachable)
      $0.during = {
        await model.choose(.wayWarm)
        await model.toggle(EntryTag.chafed)
        await model.setFlag(.tooMuch, on: "P1")
        await model.pick(.race)
        await model.share(with: .private)
      }
    }
    await model.save()
    #expect(model.answer == answer)
    #expect(!model.isNoted)
    model.choose(.wayWarm)
    #expect(model.answer.verdict == .wayWarm)
  }

  @Test func `an answer that is saved is not lost by closing, whatever is still being read`() async {
    let model = model()
    whenSaved.look = {
      #expect(!model.isNoted)
      #expect(!model.isChanged)
    }
    model.choose(.dialed)
    #expect(model.isChanged)
    await model.save()
    #expect(saved.count == 1)
  }
}

/// Something to look at in the middle of what is being tested.
@MainActor
final class Moment {
  var look: () -> Void = {}
}
