@testable import Closet
import DialedAPI
import DialedDesignCore
import DialedDomain
import DialedTestSupport
import Foundation
import Synchronization
import Testing

/// Answers as told, and keeps what it was asked.
private final class ToldAdd: AddPieceService {
  struct State {
    var start: Result<LinkRead, any Error> = .success(LinkRead(id: "R1", state: .filled))
    /// One for each ask, and the last again after that.
    var reads: [Result<LinkRead, any Error>] = []
    var add: Result<String, any Error> = .success("P9")
    var links: [String] = []
    var asked: [String] = []
    var added: [(NewPiece, String)] = []
    var during: (@Sendable () async -> Void)?
  }

  let state = Mutex(State())

  func tell(_ change: @Sendable (inout State) -> Void) {
    state.withLock { change(&$0) }
  }

  func startLinkRead(_ link: String) async throws -> LinkRead {
    await state.withLock(\.during)?()
    return try state.withLock { state in
      state.links.append(link)
      return state.start
    }.get()
  }

  func linkRead(_ id: String) async throws -> LinkRead {
    try state.withLock { state in
      state.asked.append(id)
      return state.reads.count > 1 ? state.reads.removeFirst() : state.reads.first ?? state.start
    }.get()
  }

  func addPiece(_ piece: NewPiece, key: String) async throws -> String {
    await state.withLock(\.during)?()
    return try state.withLock { state in
      state.added.append((piece, key))
      return state.add
    }.get()
  }
}

private func refused(
  _ code: String, retryAfter: String? = nil, issues: [([String], String)] = []
) -> APIFailure {
  let listed = issues.map { path, code in
    let names = path.map { #""\#($0)""# }.joined(separator: ",")
    return #"{"path":[\#(names)],"code":"\#(code)"}"#
  }
  let body = #"{"code":"\#(code)","status":400,"title":"No","issues":[\#(listed.joined(separator: ","))]}"#
  return APIFailure(
    status: 400, contentType: "application/problem+json", retryAfter: retryAfter,
    body: Data(body.utf8)
  )
}

@MainActor
final class AddByLinkModelTests {
  private let service = ToldAdd()
  private let waits = Mutex<[Duration]>([])
  private var gates = 0
  private let units = Units(temperature: .celsius, distance: .kilometres)

  /// It is 11 in the evening in UTC.
  private func make() -> AddByLinkModel {
    AddByLinkModel(
      key: "KEY", units: units, pieces: [], service: service,
      clock: FixedClock(Date(timeIntervalSince1970: 82800)), zone: .gmt,
      wait: { [weak self] time in self?.waits.withLock { $0.append(time) } },
      askGate: { [weak self] in self?.gates += 1 }
    )
  }

  /// On the form, its page still being read.
  private func reading() async -> AddByLinkModel {
    service.tell { $0.start = .success(LinkRead(id: "R1", state: .pending)) }
    let model = make()
    model.pasted = "janji.com/rover"
    await model.submitLink()
    return model
  }

  @Test func `it opens on the first step`() {
    let model = make()
    #expect(model.screen == .addByLink)
    #expect(!model.isFormOpen && !model.isReading && !model.hasWork)
    #expect(model.units == units)
    #expect(model.miss == nil && model.added == nil && model.page == nil)
    #expect(model.already.empty?.shown == "No tops yet.")
    #expect(PasteField.link.label == "Paste a product link")
    model.pasted = "j"
    #expect(model.hasWork)
  }

  @Test func `a page read before fills the form at once`() async {
    service.tell {
      $0.start = .success(LinkRead(id: "R1", state: .filled, values: .init(name: "Rover")))
    }
    let model = make()
    model.pasted = " janji.com/rover "
    await model.submitLink()
    #expect(service.state.withLock(\.links) == ["https://janji.com/rover"])
    #expect(model.isFormOpen && model.hasWork)
    #expect(!model.isReading && !model.paste.isSending)
    #expect(model.draft.link == "https://janji.com/rover")
    #expect(model.draft.name == "Rover" && model[.name, \.name] == "Rover")
    #expect(model.isFromLink(.name) && !model.isFromLink(.brand))
    #expect(model.miss == nil)
  }

  @Test func `a page still being read is asked after until it answers`() async {
    let model = await reading()
    #expect(model.isReading && model.isWaiting(.name) && !model.isWaiting(.size))
    service.tell {
      $0.reads = [
        .success(LinkRead(id: "R1", state: .pending, values: .init(brand: "Janji"))),
        .failure(APIFailure.unreachable),
        .success(LinkRead(id: "R1", state: .filled, values: .init(name: "Rover")))
      ]
    }
    await model.waitForPage()
    #expect(service.state.withLock(\.asked) == ["R1", "R1", "R1"])
    #expect(waits.withLock { $0 } == Array(repeating: .seconds(2), count: 3))
    #expect(model.draft.brand == "Janji" && model.draft.name == "Rover")
    #expect(!model.isReading && !model.isWaiting(.layer))
    #expect(model.miss == nil)
  }

  @Test func `after two minutes it stops asking`() async {
    let model = await reading()
    await model.waitForPage()
    #expect(service.state.withLock(\.asked).count == 60)
    #expect(!model.isReading)
    #expect(model.miss == .unread)
  }

  @Test func `a page that said something before it was given up on was not missed`() async {
    let model = await reading()
    service.tell {
      $0.reads = [.success(LinkRead(id: "R1", state: .pending, values: .init(name: "Rover")))]
    }
    await model.waitForPage()
    #expect(!model.isReading)
    #expect(model.miss == nil)
  }

  @Test func `a page missed while waiting says so, unless it filled something`() async {
    let model = await reading()
    service.tell { $0.reads = [.success(LinkRead(id: "R1", state: .missed))] }
    await model.waitForPage()
    #expect(model.miss == .unread)
    #expect(service.state.withLock(\.asked).count == 1)
    let other = await reading()
    service.tell {
      $0.reads = [.success(LinkRead(id: "R1", state: .missed, values: .init(name: "Rover")))]
    }
    await other.waitForPage()
    #expect(other.miss == nil)
  }

  @Test func `a changed link is no longer waited for`() async {
    let model = await reading()
    model[.link, \.link] = "https://other.example"
    #expect(!model.isReading)
    await model.waitForPage()
    #expect(service.state.withLock(\.asked).isEmpty)
    #expect(model.miss == nil)
  }

  @Test func `the wait ends with the screen`() async {
    let model = AddByLinkModel(
      key: "KEY", units: units, pieces: [], service: service, clock: FixedClock(.distantPast), zone: .gmt,
      wait: { _ in throw CancellationError() }, askGate: {}
    )
    service.tell { $0.start = .success(LinkRead(id: "R1", state: .pending)) }
    await model.submitLink()
    await model.waitForPage()
    #expect(service.state.withLock(\.asked).isEmpty)
    #expect(model.isReading && model.miss == nil)
  }

  @Test(arguments: [
    refused("INTERNAL"), refused("NEW_CODE"), .unreadable(status: 502), .locked
  ])
  func `a page that can't be read opens the form empty, with the link kept`(
    failure: APIFailure
  ) async {
    service.tell { $0.start = .failure(failure) }
    let model = make()
    model.pasted = "janji.com"
    await model.submitLink()
    var draft = GarmentDraft()
    draft.link = "https://janji.com"
    #expect(model.isFormOpen && !model.isReading)
    #expect(model.draft == draft)
    #expect(model.miss == .unread)
  }

  @Test func `a page known to be unreadable is missed at once`() async {
    service.tell { $0.start = .success(LinkRead(id: "R1", state: .missed)) }
    let model = make()
    await model.submitLink()
    #expect(model.miss == .unread)
  }

  @Test(arguments: [
    ("1800", "11:30 PM"), ("7200", "1:00 AM tomorrow"), (nil, "11:00 PM")
  ])
  func `out of reads, the form opens and says when they are back`(
    wait: String?, time: String
  ) async {
    service.tell { $0.start = .failure(refused("RATE_LIMITED", retryAfter: wait)) }
    let model = make()
    await model.submitLink()
    #expect(model.isFormOpen)
    #expect(model.miss == .noReads(until: time))
  }

  @Test func `a link the server will not have stays on the first step`() async {
    let model = make()
    let cases: [(APIFailure, String)] = [
      (refused("LINK_DENIED"), "That link isn't allowed here. Remove it to save the rest."),
      (
        refused("INVALID_REQUEST", issues: [(["url"], "too_big")]),
        "That link is too long. Paste the shop page's address."
      ),
      (refused("INVALID_REQUEST"), "That isn't a link. Paste the address of the shop's page.")
    ]
    for (failure, words) in cases {
      service.tell { $0.start = .failure(failure) }
      await model.submitLink()
      #expect(model.paste.messages == [.link: words])
      #expect(!model.isFormOpen && !model.paste.isSending)
    }
  }

  @Test func `a dropped connection is tried again from the first step`() async {
    service.tell { $0.start = .failure(APIFailure.unreachable) }
    let model = make()
    await model.submitLink()
    #expect(model.paste.failure == "Your connection dropped.")
    #expect(!model.isFormOpen)
  }

  @Test func `what the root answers is said nowhere here`() async {
    let model = make()
    for failure: any Error in [
      refused("TERMS_NOT_ACCEPTED"), refused("ACCOUNT_LEAVING"), refused("AUTH_REQUIRED"),
      CancellationError()
    ] {
      service.tell {
        $0.start = .failure(failure)
        $0.add = .failure(failure)
      }
      await model.submitLink()
      await model.submit()
      #expect(!model.isFormOpen && !model.paste.isSending && !model.form.isSending)
      #expect(model.paste.landing == nil && model.form.landing == nil)
    }
    #expect(gates == 4)
  }

  @Test func `a second press sends nothing`() async {
    let model = make()
    service.tell { $0.during = { await model.submitLink() } }
    await model.submitLink()
    #expect(service.state.withLock(\.links).count == 1)
    service.tell { $0.during = { await model.submit() } }
    await model.submit()
    #expect(service.state.withLock(\.added).count == 1)
  }

  @Test func `adding sends the form with the one key, and says it is done`() async {
    let model = await reading()
    model[.name, \.name] = "Rover"
    model[.windResistant, \.isWindResistant] = true
    service.tell { $0.add = .failure(APIFailure.unreachable) }
    await model.submit()
    #expect(model.form.failure == "Your connection dropped.")
    #expect(model.added == nil && model.hasWork)
    service.tell { $0.add = .success("P9") }
    await model.submit()
    #expect(model.added == "P9" && !model.hasWork)
    #expect(model.form.landing?.status == .succeeded("Added to your closet."))
    let sent = service.state.withLock(\.added)
    #expect(sent.map(\.1) == ["KEY", "KEY"])
    #expect(sent.map(\.0.name) == ["Rover", "Rover"])
    #expect(sent.last?.0.windResistant == .holds)
    #expect(sent.last?.0.waterResistant == nil, "the page may still answer it")
  }

  @Test func `once the page is read an untouched switch is off`() async {
    let model = make()
    await model.submitLink()
    await model.submit()
    #expect(service.state.withLock(\.added).last?.0.waterResistant == .lacks)
  }

  @Test func `a refused field is marked until it is changed`() async {
    let model = make()
    service.tell {
      $0.add = .failure(refused("INVALID_REQUEST", issues: [
        (["garment", "name"], "too_small"), (["garment", "layer"], "invalid_value")
      ]))
    }
    await model.submit()
    #expect(model.form.messages == [
      .name: "Give it a name.", .layer: "Our end failed. Nothing changed."
    ])
    model[.name, \.name] = ""
    #expect(model.form.messages[.name] != nil, "nothing was changed")
    model[.name, \.name] = "Rover"
    #expect(model.form.messages[.name] == nil)
  }

  @Test func `a link that may not be saved is marked on the form`() async {
    let model = make()
    service.tell { $0.add = .failure(refused("LINK_DENIED")) }
    await model.submit()
    #expect(model.form.messages == [
      .link: "That link isn't allowed here. Remove it to save the rest."
    ])
  }

  @Test(arguments: [refused("CONFLICT"), refused("INVALID_REQUEST"), .unreadable(status: 502)])
  func `any other failure is ours`(failure: APIFailure) async {
    let model = make()
    service.tell { $0.add = .failure(failure) }
    await model.submit()
    #expect(model.form.failure == "Our end failed. Nothing changed.")
  }
}
