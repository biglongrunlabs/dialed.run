import DialedDesignCore
import DialedDomain
import Testing

private enum Refused: SessionEnding {
  case ended, other

  var endsSession: Bool {
    self == .ended
  }
}

@MainActor
private final class Phone {
  var isSignedIn = false
}

@MainActor
struct DraftsTests {
  private let phone = Phone()
  private let drafts: Drafts

  init() {
    drafts = Drafts { [phone] in phone.isSignedIn }
  }

  // MARK: What is held

  @Test func `a form with nothing typed holds nothing`() {
    let hold = DraftHold()
    drafts.hold(hold, hasWork: false)
    #expect(!drafts.isHeld)
    drafts.hold(hold, hasWork: true)
    #expect(drafts.isHeld)
    drafts.hold(hold, hasWork: false)
    #expect(!drafts.isHeld)
  }

  @Test func `a form that went away holds nothing, also when it never said so`() {
    let hold = DraftHold()
    drafts.hold(hold, hasWork: true)
    drafts.leave(hold)
    #expect(!drafts.isHeld)
    drafts.hold(DraftHold(), hasWork: true)
    #expect(!drafts.isHeld)
  }

  // MARK: Leaving for another screen

  @Test func `with nothing typed, the runner goes at once`() {
    var went = 0
    drafts.hold(DraftHold(), hasWork: false)
    drafts.leaveForms { went += 1 }
    #expect(went == 1)
    #expect(!drafts.isAskingToLeave)
  }

  @Test func `with something typed they are asked, and Discard goes on, once`() {
    var went = 0
    let hold = DraftHold()
    drafts.hold(hold, hasWork: true)
    drafts.leaveForms { went += 1 }
    #expect(drafts.isAskingToLeave)
    #expect(went == 0)
    // The system closes the question, and then its button answers.
    drafts.stopAsking()
    #expect(!drafts.isAskingToLeave)
    #expect(drafts.isHeld)
    drafts.discard()
    #expect(went == 1)
    #expect(!drafts.isHeld)
    drafts.discard()
    #expect(went == 1)
  }

  @Test func `each form that holds something is given up, and no other`() {
    var given: [String] = []
    let (under, over, empty) = (DraftHold(), DraftHold(), DraftHold())
    drafts.hold(under, hasWork: true) { given.append("under") }
    drafts.hold(over, hasWork: true) { given.append("over") }
    drafts.hold(empty, hasWork: false) { given.append("empty") }
    drafts.leaveForms { given.append("went") }
    #expect(given.isEmpty)
    drafts.discard()
    #expect(given == ["under", "over", "went"])
  }

  @Test func `a button that answers before the question closes closes it`() {
    let hold = DraftHold()
    drafts.hold(hold, hasWork: true)
    drafts.leaveForms {}
    drafts.discard()
    #expect(!drafts.isAskingToLeave)
  }

  @Test func `signing out ends the question, and it leads nowhere`() {
    var went = 0
    let hold = DraftHold()
    drafts.hold(hold, hasWork: true)
    drafts.leaveForms { went += 1 }
    drafts.abandon()
    #expect(!drafts.isAskingToLeave)
    drafts.discard()
    #expect(went == 0)
  }

  // MARK: What is covered

  @Test func `a form under a gate is covered and has not gone`() {
    let hold = DraftHold()
    drafts.hold(hold, hasWork: true)
    drafts.show(.gate)
    drafts.leave(hold)
    #expect(drafts.isHeld)
    drafts.show(.logIn)
    drafts.leave(hold)
    #expect(!drafts.isHeld)
  }

  @Test func `a form stays covered when what it held is saved, until it goes`() {
    let hold = DraftHold()
    drafts.hold(hold, hasWork: true)
    #expect(!drafts.isCovering)
    drafts.show(.logIn)
    drafts.hold(hold, hasWork: false)
    #expect(drafts.isCovering)
    drafts.leave(hold)
    #expect(!drafts.isCovering)
  }

  @Test func `the form in front draws what lies over them`() {
    let (behind, front) = (DraftHold(), DraftHold())
    #expect(!drafts.isInFront(behind))
    drafts.hold(behind, hasWork: true)
    drafts.hold(front, hasWork: false)
    drafts.hold(behind, hasWork: true)
    #expect(drafts.isInFront(front))
    #expect(!drafts.isInFront(behind))
    #expect(drafts.isHeld)
    drafts.leave(front)
    #expect(drafts.isInFront(behind))
  }

  @Test func `what a covered form holds changes, and it stays behind`() {
    let (behind, front) = (DraftHold(), DraftHold())
    drafts.hold(behind, hasWork: false)
    drafts.hold(front, hasWork: true)
    drafts.leave(behind)
    drafts.update(behind, hasWork: true) {}
    #expect(drafts.isInFront(front))
    var gaveUp = 0
    drafts.update(front, hasWork: false) { gaveUp += 1 }
    #expect(!drafts.isHeld)
    drafts.update(front, hasWork: true) { gaveUp += 1 }
    #expect(drafts.isHeld)
    drafts.discard()
    #expect(gaveUp == 1)
  }

  // MARK: Sending

  /// Sends once, and is refused as many times as told.
  private func send(refusals: Int, _ sent: Sent) -> Task<String, any Error> {
    Task {
      try await drafts.sending {
        sent.count += 1
        if sent.count <= refusals {
          throw Refused.ended
        }
        return "saved"
      }
    }
  }

  private func settle() async {
    for _ in 0 ..< 100 {
      await Task.yield()
    }
  }

  @Test func `it waits for the runner to log in again, then sends the same thing`() async throws {
    let sent = Sent()
    let saving = send(refusals: 2, sent)
    await settle()
    #expect(sent.count == 1)
    drafts.loggedInAgain()
    await settle()
    #expect(sent.count == 2)
    drafts.loggedInAgain()
    #expect(try await saving.value == "saved")
    #expect(sent.count == 3)
  }

  @Test func `signing out instead sends nothing`() async {
    let sent = Sent()
    let saving = send(refusals: 1, sent)
    await settle()
    drafts.abandon()
    await #expect(throws: CancellationError.self) { try await saving.value }
    #expect(sent.count == 1)
  }

  @Test func `a refusal that comes after the next runner logged in sends nothing for them`() async {
    phone.isSignedIn = true
    let sent = Sent()
    await #expect(throws: CancellationError.self) {
      try await drafts.sending {
        sent.count += 1
        drafts.abandon()
        throw Refused.ended
      }
    }
    #expect(sent.count == 1)
  }

  @Test func `a refusal of an older token is sent again at once`() async throws {
    phone.isSignedIn = true
    let sent = Sent()
    #expect(try await send(refusals: 1, sent).value == "saved")
    #expect(sent.count == 2)
  }

  @Test func `under Log in, nothing is sent before the root knows who logged in`() async {
    phone.isSignedIn = true
    drafts.show(.logIn)
    let sent = Sent()
    let saving = send(refusals: 1, sent)
    await settle()
    #expect(sent.count == 1)
    drafts.abandon()
    await #expect(throws: CancellationError.self) { try await saving.value }
    #expect(sent.count == 1)
  }

  @Test func `whoever goes again before it is sent takes it with them`() async {
    phone.isSignedIn = false
    let sent = Sent()
    let saving = send(refusals: 1, sent)
    await settle()
    drafts.loggedInAgain()
    drafts.abandon()
    await #expect(throws: CancellationError.self) { try await saving.value }
    #expect(sent.count == 1)
  }

  @Test func `a refusal that comes after logging in again does not wait for another`() async throws {
    let sent = Sent()
    let answer = try await drafts.sending {
      sent.count += 1
      if sent.count == 1 {
        drafts.loggedInAgain()
        throw Refused.ended
      }
      return "saved"
    }
    #expect(answer == "saved")
  }

  @Test func `each attempt is under the sign-in of its time, and one inside it too`() async throws {
    var turns: [Int?] = []
    drafts.belong(to: 1)
    let answer = try await drafts.sending {
      turns.append(SignInTurn.current)
      if turns.count == 1 {
        drafts.belong(to: 2)
        try await drafts.sending { turns.append(SignInTurn.current) }
        drafts.loggedInAgain()
        throw SignInChanged()
      }
      return "saved"
    }
    #expect(answer == "saved")
    #expect(turns == [1, 1, 2])
    #expect(SignInTurn.current == nil)
  }

  @Test func `any other refusal is the form's`() async {
    let sent = Sent()
    await #expect(throws: Refused.other) {
      try await drafts.sending {
        sent.count += 1
        throw Refused.other
      }
    }
    #expect(sent.count == 1)
  }

  @Test func `what is sent in parts goes on after logging in again, not after signing out`() throws {
    let typist = drafts.typist
    try drafts.check(typist)
    drafts.loggedInAgain()
    try drafts.check(typist)
    drafts.abandon()
    #expect(throws: CancellationError.self) { try drafts.check(typist) }
    try drafts.check(drafts.typist)
  }

  @Test func `abandoning forgets every form`() {
    let hold = DraftHold()
    drafts.hold(hold, hasWork: true)
    drafts.abandon()
    #expect(!drafts.isHeld)
  }
}

@MainActor
private final class Sent {
  var count = 0
}
