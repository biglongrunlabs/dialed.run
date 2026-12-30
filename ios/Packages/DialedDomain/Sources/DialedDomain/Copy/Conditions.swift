/// The words of Your conditions, which are the website's.
public enum ConditionsCopy: String, CaseIterable, Sendable {
  case following = "Following"
  case yours = "Your conditions"
  case meanwhile = "Meanwhile: what people wore in your conditions"
  case finding = "Finding weather"
  case weatherFor = "Weather for {place}"
  case noWeather = "No weather yet"
  case noWeatherWhy = "No weather for {place} yet. It shows after the first reading."
  case whereYouAre = "where you are"
  case openTheCall = "Open the Call"
  case whereDoYouRun = "Where do you run?"
  case setYourCityWhy = "Set your city and we'll match its weather."
  case setYourCity = "Set your city"
  case tooFew = "Not enough runs yet"
  case fewer = "Fewer than five runners logged {conditions} in two weeks, which is too few to show without showing who."
  case ownRecord = "Your own record in this band is on the Call."
  case same = "Same conditions"
  case logged = "{count} runners logged this"
  case inThreeDays = "In {conditions}, in the last three days, wherever they were."
  case inTwoWeeks = "In {conditions}, wherever they were. Too few in three days, so this looks back two weeks."
  case whatTheyWore = "What they wore"
  case lineInThreeDays = "{count} runners logged {conditions} in the last 3 days."
  case lineInTwoWeeks = "{count} runners logged {conditions} in the last 2 weeks."
  case outOf = "{count} of {all} runners"
  case all = "All"
  case most = "Most"
  case some = "Some"
}

public extension CopyKey {
  static func conditions(_ words: ConditionsCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }
}

public extension ConditionsCopy {
  /// Its words with each blank filled in, by the blank's name.
  func filled(_ blanks: [String: Forms]) -> Forms {
    blanks.reduce(Forms(rawValue)) { words, blank in
      Forms(
        shown: words.shown.replacing("{\(blank.key)}", with: blank.value.shown),
        said: words.said.replacing("{\(blank.key)}", with: blank.value.said)
      )
    }
  }
}
