import DialedDesignCore
import DialedDomain
import Testing

struct CloseQuestionTests {
  @Test func `what is lost is asked about in the form's own words`() {
    let question = CloseQuestion(.log(.discardPicks))
    #expect(question.text == "Discard your picks?")
    #expect(question.note == nil)
    #expect(question.button == .action(.discard))
  }

  @Test(arguments: [nil, "It changes later."])
  func `what may be saved is never called lost`(note: String?) {
    let question = CloseQuestion(mayBeSaved: note)
    #expect(question.text == "This may already be saved. Close anyway?")
    #expect(question.note == note)
    #expect(question.button == .action(.close))
  }
}
