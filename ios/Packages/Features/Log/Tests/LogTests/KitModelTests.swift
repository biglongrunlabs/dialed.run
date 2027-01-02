import DialedAPI
import DialedDesignCore
import DialedDomain
import Foundation
@testable import Log
import Testing

@MainActor
struct KitModelTests {
  let service = ToldService()
  let gates = Tally()
  let pauses = Tally()
  /// The kits the run was told of.
  let kept = Tally()
  /// The times it went on to the verdict.
  let attached = Tally()
  let photos = ToldPhotos()

  let keys = Tally()

  func model(
    _ options: KitOptions = .test(), sharing: Sharing = Sharing(),
    drafts: Drafts = Drafts { true }
  ) -> KitModel {
    KitModel(
      options: options, sharing: sharing, runID: "R1",
      makeKey: { [keys] in
        keys.add()
        return "key-\(keys.count)"
      },
      context: LogContext(
        service: service, drafts: drafts, owed: .test(service),
        askGate: { [gates] in gates.add() },
        pause: { [pauses] _ in
          pauses.add()
          try Task.checkCancellation()
        }
      ),
      photos: photos.asked,
      onAttached: { [kept] _ in kept.add() },
      onDone: { [attached] _ in attached.add() }
    )
  }

  func suggest(_ ids: String...) {
    service.tell {
      $0.suggestion = .success(SuggestedKit(pieceIDs: ids, day: .test, conditions: .test))
    }
  }

  // MARK: The suggestion

  @Test func `the kit worn nearest is suggested, without what the closet lost`() async {
    suggest("P2", "gone", "P1")
    let model = model()
    #expect(model.suggestion == .checking)
    await model.start()
    let kit = SuggestedKit(pieceIDs: ["P2", "gone", "P1"], day: .test, conditions: .test)
    #expect(model.suggestion == .kit(kit, pieces: [.test("P2"), .test("P1")]))
    #expect(pauses.count == 0)
    #expect(model.units == .init(temperature: .fahrenheit, distance: .miles))
  }

  @Test func `it is looked for once`() async {
    suggest("P1")
    let model = model()
    await model.start()
    await model.start()
    #expect(service.now.asked == ["suggested R1"])
  }

  @Test(arguments: [.success(nil), .failure(.unreachable)] as [Result<SuggestedKit?, APIFailure>])
  func `none, or one that failed, is no suggestion`(
    answer: Result<SuggestedKit?, APIFailure>
  ) async {
    service.tell { $0.suggestion = answer }
    let model = model()
    await model.start()
    #expect(model.suggestion == .none)
    #expect(model.attaching.failure == nil)
    await model.acceptSuggestion()
    #expect(service.now.attached.isEmpty)
  }

  @Test func `the suggestion is attached in one tap`() async {
    suggest("P2", "P1")
    let model = model()
    await model.start()
    await model.acceptSuggestion()
    #expect(service.now.attached == [["R1", "key-1", "P2", "P1"]])
    #expect(attached.count == 1)
  }

  @Test func `a suggestion that would not send is what Try again sends`() async {
    suggest("P2", "P1")
    service.tell { $0.attach = .failure(APIFailure.unreachable) }
    let model = model()
    await model.start()
    await model.next()
    #expect(model.needsAPiece)
    await model.acceptSuggestion()
    #expect(!model.needsAPiece)
    #expect(model.picked == ["P2", "P1"])
    #expect(attached.count == 0)
    service.tell { $0.attach = .success("K1") }
    await model.next()
    #expect(service.now.attached.last == ["R1", "key-1", "P2", "P1"])
    #expect(attached.count == 1)
  }

  @Test func `changing it picks the suggestion's pieces and folds it away`() async {
    suggest("P2", "P1")
    let model = model()
    await model.start()
    await model.next()
    #expect(model.isSuggestionOpen)
    model.changeSuggestion()
    #expect(model.picked == ["P2", "P1"])
    #expect(!model.isSuggestionOpen)
    #expect(!model.needsAPiece)
    #expect(service.now.attached.isEmpty)
  }

  @Test func `the suggestion comes with the weather`() async {
    suggest("P1")
    service.tell {
      $0.options = [
        .failure(.unreachable), .success(.test(conditions: nil, isWeatherPending: true)),
        .success(.test())
      ]
    }
    let model = model(.test(conditions: nil, isWeatherPending: true))
    #expect(model.suggestion == .onItsWay)
    #expect(!model.isFiltered)
    await model.start()
    #expect(pauses.count == 3)
    #expect(model.isFiltered)
    #expect(model.options == .test())
    guard case .kit = model.suggestion else { Issue.record("no suggestion"); return }
  }

  @Test func `weather that came to nothing leaves the closet unfiltered`() async {
    service.tell { $0.options = [.success(.test(conditions: nil))] }
    let model = model(.test(conditions: nil, isWeatherPending: true))
    await model.start()
    #expect(model.suggestion == .none)
    #expect(!model.isFiltered)
  }

  @Test func `a filter the runner turned off stays off when the weather comes`() async {
    service.tell { $0.options = [.success(.test())] }
    let model = model(.test(isWeatherPending: true))
    model.isFiltered = false
    await model.start()
    #expect(!model.isFiltered)
  }

  @Test func `it stops asking after three minutes`() async {
    let model = model(.test(conditions: nil, isWeatherPending: true))
    await model.start()
    #expect(pauses.count == 18)
    #expect(model.suggestion == .onItsWay)
  }

  @Test func `weather that came while a page was open brings its suggestion`() async {
    suggest("P1")
    let model = model(.test(conditions: nil, isWeatherPending: true))
    // The wait has ended, so only the page's closing finds it.
    await model.start()
    service.tell { $0.options = [.success(.test())] }
    await model.reload()
    #expect(model.isFiltered)
    guard case .kit = model.suggestion else { Issue.record("no suggestion"); return }
    await model.start()
    #expect(service.now.asked.count { $0 == "suggested R1" } == 1)
  }

  @Test func `weather still on its way after a page closes is waited for still`() async {
    service.tell { $0.options = [.success(.test(conditions: nil, isWeatherPending: true))] }
    let model = model(.test(conditions: nil, isWeatherPending: true))
    await model.reload()
    #expect(model.suggestion == .onItsWay)
    #expect(!service.now.asked.contains("suggested R1"))
  }

  @Test func `a screen that has gone stops waiting`() async {
    let model = model(.test(conditions: nil, isWeatherPending: true))
    let waiting = Task { await model.start() }
    waiting.cancel()
    await waiting.value
    #expect(pauses.count == 1)
    #expect(service.now.asked.isEmpty)
  }

  @Test func `a suggestion that comes after the screen has gone is not taken`() async {
    let model = model()
    let looking = Task { await model.start() }
    looking.cancel()
    await looking.value
    #expect(model.suggestion == .checking)
  }

  // MARK: The picker

  @Test func `the filter leaves what suits the run, and what was touched`() {
    let model = model()
    #expect(model.groups.map(\.name) == ["tops", "hands_head"])
    #expect(model.groups.map(\.id) == ["tops", "hands_head"])
    #expect(model.groups.map(\.isRow) == [true, false])
    #expect(model.groups.map(\.matches) == [2, 0])
    #expect(model.groups.map { $0.shown.map(\.id) } == [["P1", "P2"], []])
    model.isFiltered = false
    #expect(model.groups.map { $0.shown.map(\.id) } == [["P1", "P2", "P3"], ["P4"]])
    model.toggle("P3")
    model.toggle("P4")
    model.isFiltered = true
    #expect(model.groups.map(\.picked) == [1, 1])
    model.toggle("P3")
    #expect(!model.isPicked("P3"))
    #expect(model.isPicked("P4"))
    #expect(model.groups.map { $0.shown.map(\.id) } == [["P1", "P2", "P3"], ["P4"]])
    #expect(model.groups.map { $0.pieces.count } == [3, 1])
    #expect(model.staysFiltered(.test("P1")))
    #expect(model.staysFiltered(.test("P3", isMatch: false)))
    #expect(!model.staysFiltered(.test("P9", isMatch: false)))
  }

  @Test func `a piece the suggestion put in is shown, whatever the weather`() async {
    suggest("P3")
    let model = model()
    await model.start()
    model.changeSuggestion()
    #expect(model.groups.first?.shown.map(\.id) == ["P1", "P2", "P3"])
  }

  @Test func `an empty closet takes a piece added on the web`() async {
    let model = model(.test(groups: []))
    #expect(model.isClosetEmpty)
    model.addPiece()
    #expect(model.page == .addPiece)
    await model.reload()
    #expect(model.isClosetEmpty)
    service.tell { $0.options = [.success(.test())] }
    await model.reload()
    #expect(!model.isClosetEmpty)
  }
}

extension KitModelTests {
  // MARK: Next

  @Test func `going on with nothing picked asks for a piece`() async {
    let model = model()
    await model.next()
    #expect(model.needsAPiece)
    await model.next()
    #expect(model.asks == 2)
    #expect(service.now.attached.isEmpty)
    model.toggle("P1")
    #expect(!model.needsAPiece)
  }

  @Test func `a retry sends the same picks under the same key`() async {
    service.tell { $0.attach = .failure(APIFailure.unreachable) }
    let model = model()
    model.toggle("P2")
    model.toggle("P1")
    await model.next()
    #expect(model.attaching.failure?.cause == "Your connection dropped.")
    #expect(model.attaching.failure?.canRetry == true)
    #expect(model.picked == ["P2", "P1"])
    #expect(attached.count == 0)
    service.tell { $0.attach = .success("K1") }
    await model.next()
    let sent = ["R1", "key-1", "P2", "P1"]
    #expect(service.now.attached == [sent, sent])
    #expect(attached.count == 1)
  }

  @Test func `it is sent once`() async {
    let model = model()
    model.toggle("P1")
    service.tell { $0.during = { await model.next() } }
    await model.next()
    #expect(service.now.attached.count == 1)
  }

  @Test func `what is on its way cannot be changed`() async {
    suggest("P2")
    let model = model()
    await model.start()
    model.toggle("P1")
    service.tell {
      $0.attach = .failure(APIFailure.unreachable)
      $0.during = {
        await model.toggle("P3")
        await model.changeSuggestion()
        await model.share(with: .private)
      }
    }
    await model.next()
    #expect(model.picked == ["P1"])
    #expect(model.audience == .runners)
    #expect(model.isSuggestionOpen)
    #expect(model.groups.first?.shown.map(\.id) == ["P1", "P2"])
  }

  @Test func `a pick that left the closet goes, and the rest are sent`() async {
    suggest("P1", "P2")
    service.tell {
      $0.attach = .failure(refused("CONFLICT"))
      $0.options = [.success(.test(groups: [KitGroup(name: "tops", pieces: [.test("P2")])]))]
    }
    let model = model()
    await model.start()
    await model.acceptSuggestion()
    #expect(model.attaching.failure?.cause == "This changed since you loaded it.")
    #expect(model.picked == ["P2"])
    guard case let .kit(_, pieces) = model.suggestion else { Issue.record("no suggestion"); return }
    #expect(pieces == [.test("P2")])
    service.tell {
      $0.attach = .success("K1")
      $0.kit = .success(.test(pieces: [.test("P2")]))
    }
    await model.next()
    #expect(service.now.attached.last == ["R1", "key-2", "P2"])
    #expect(attached.count == 1)
  }

  @Test func `a closet that could not be read again keeps the picks`() async {
    service.tell { $0.attach = .failure(refused("CONFLICT")) }
    let model = model()
    model.toggle("P1")
    await model.next()
    #expect(model.picked == ["P1"])
    #expect(service.now.asked == ["options R1"])
  }

  @Test func `a dropped connection does not read the closet again`() async {
    service.tell { $0.attach = .failure(APIFailure.unreachable) }
    let model = model()
    model.toggle("P1")
    await model.next()
    #expect(service.now.asked.isEmpty)
  }

  @Test func `an unfinished account is the root's to answer`() async {
    service.tell { $0.attach = .failure(refused("TERMS_NOT_ACCEPTED")) }
    let model = model()
    model.toggle("P1")
    await model.next()
    #expect(gates.count == 1)
  }

  @Test func `a screen that has gone says nothing failed`() async {
    service.tell { $0.attach = .failure(CancellationError()) }
    let model = model()
    model.toggle("P1")
    await model.next()
    #expect(model.attaching.failure == nil)
    #expect(!model.attaching.isSending)
    #expect(attached.count == 0)
  }
}
