@testable import DialedDomain
import Testing

struct CopyKeyTests {
  /// One line per set of words.
  static let sets: [[CopyKey]] = [
    ActionCopy.allCases.map(CopyKey.action),
    AddPieceCopy.allCases.map(CopyKey.addPiece),
    AuthCopy.allCases.map(CopyKey.auth),
    BlurCopy.allCases.map(CopyKey.blur),
    CallCopy.allCases.map(CopyKey.call),
    ClosetCopy.allCases.map(CopyKey.closet),
    ClosetGroupCopy.allCases.map(CopyKey.closetGroup),
    ConditionsCopy.allCases.map(CopyKey.conditions),
    EntryCopy.allCases.map(CopyKey.entry),
    FailureCopy.allCases.map(CopyKey.failure),
    FeedCopy.allCases.map(CopyKey.feed),
    FormCopy.allCases.map(CopyKey.form),
    GarmentCopy.allCases.map(CopyKey.garment),
    GateCopy.allCases.map(CopyKey.gate),
    LogCopy.allCases.map(CopyKey.log),
    PhotoCopy.allCases.map(CopyKey.photo),
    PieceCopy.allCases.map(CopyKey.piece),
    PluralCopy.allCases.map(CopyKey.plural),
    RunsCopy.allCases.map(CopyKey.runs),
    ShellCopy.allCases.map(CopyKey.shell),
    WeatherCopy.allCases.map(CopyKey.weather),
    WebCopy.allCases.map(CopyKey.web),
    YouCopy.allCases.map(CopyKey.you)
  ]

  @Test(arguments: sets) func `every key has words`(keys: [CopyKey]) {
    for key in keys {
      #expect(key.text.contains(/\w/))
    }
  }

  @Test func `the placeholder title is the product name`() {
    #expect(CopyKey.shell(.placeholderTitle).text == "dialed.run")
  }

  @Test func `a key that counts something says how many`() {
    #expect(CopyKey.form(.manyFixes).text(3) == "3 fields need a fix.")
  }

  @Test func `screens are named by stable ids`() {
    #expect(ScreenID.allCases.map(\.rawValue) == [
      "placeholder", "update", "logIn", "logInAgain", "finishFirst", "closet", "feed", "entry",
      "call", "you", "pieceDetail", "addByLink", "logRun", "runDistance", "attachKit", "kitCategory",
      "verdict", "specifics"
    ])
  }

  @Test func `a paragraph is its sentences, a space apart`() {
    #expect(
      CopyKey.paragraph(.noneYetFinished, .healthChoice).text
        == "Finished one and don't see it? You choose who sees it."
    )
  }

  @Test func `one piece is not counted as pieces`() {
    #expect(CopyKey.pieces(1) == "1 piece")
    #expect(CopyKey.pieces(47) == "47 pieces")
  }
}
