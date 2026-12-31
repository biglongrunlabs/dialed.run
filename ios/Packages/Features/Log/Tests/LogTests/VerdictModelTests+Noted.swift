import DialedDesignCore
import DialedDomain
@testable import Log
import Testing

extension VerdictModelTests {
  @Test func `the Noted line says what moved`() async {
    service.tell { $0.wear = BandWear(worn: 8, total: 9) }
    let model = model()
    model.choose(.dialed)
    await model.save()
    #expect(model.noted == Forms(
      shown: "Rover is now 8 of 9 in 32–41°.",
      said: "Rover is now on 8 of 9 runs in 32 to 41 degrees."
    ))
    #expect(service.now.asked == ["wear P1 0"])
  }

  @Test func `it is Noted before what moved is read`() async {
    let model = model()
    let seen = Tally()
    service.tell {
      $0.duringWear = {
        if await model.isNoted, await !model.saving.isSending {
          seen.add()
        }
      }
    }
    model.choose(.dialed)
    await model.save()
    #expect(seen.count == 1)
  }

  @Test func `a count that could not be read leaves Noted alone`() async {
    let model = model()
    model.choose(.dialed)
    await model.save()
    #expect(model.isNoted)
    #expect(model.noted == nil)
    #expect(model.saving.failure == nil)
  }

  @Test(arguments: [
    (
      Kit.test(conditions: nil),
      "Logged. No weather came with this run, so no temperature record moved."
    ),
    (.test(pieces: []), "Logged. No kit on this run, so no garment record moved.")
  ])
  func `a run that moved nothing says why`(kit: Kit, words: String) async {
    let model = model(kit)
    model.choose(.dialed)
    await model.save()
    #expect(model.noted == Forms(words))
  }

  @Test func `a kit with a verdict is counted where that put it`() async {
    service.tell { $0.wear = BandWear(worn: 1, total: 1) }
    let model = model(.test(answer: .init(verdict: .wayCold, audience: .private)))
    await model.save()
    #expect(service.now.asked == ["wear P1 -5"])
  }

  @Test func `once it is noted nothing can change it`() async {
    let model = model()
    model.choose(.dialed)
    await model.save()
    let answer = model.answer
    model.choose(.wayWarm)
    model.toggle(.chafed)
    model.setFlag(.tooMuch, on: "P1")
    model.pick(.race)
    model.share(with: .private)
    await model.save()
    #expect(model.answer == answer)
    #expect(service.now.submitted.count == 1)
    #expect(saved.count == 1)
  }
}
