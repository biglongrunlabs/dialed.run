/// What the server says to a `CallAsk`. Every sentence in it is the server's.
public enum CallAnswer: Equatable, Sendable {
  case count(CallCount)
  case call(TheCall)
}

/// Below the threshold: the verdicts still to give before the first Call.
public struct CallCount: Equatable, Sendable {
  public let title: String
  public let remaining: Int
  /// What `remaining` counts: "more verdicts".
  public let noun: String
  /// How many verdicts the first Call takes.
  public let threshold: Int
  /// Whether the runner has given any verdict, counted or not.
  public let hasVerdicts: Bool
  public let coverage: [CoverageRung]

  public init(
    title: String, remaining: Int, noun: String, threshold: Int, hasVerdicts: Bool,
    coverage: [CoverageRung]
  ) {
    self.title = title
    self.remaining = remaining
    self.noun = noun
    self.threshold = threshold
    self.hasVerdicts = hasVerdicts
    self.coverage = coverage
  }

  /// "4 of 15 verdicts counted".
  public var counted: String {
    "\(threshold - remaining) of \(threshold) verdicts counted"
  }

  /// The runner has given verdicts, and none was on a run with conditions.
  public var isNoneCounted: Bool {
    hasVerdicts && remaining == threshold
  }
}

/// One band of temperature the runner has run in, or a gap between two.
public struct CoverageRung: Equatable, Identifiable, Sendable {
  public let id: Double
  public let band: Forms
  public let verdicts: Int

  public init(floorC: Double, band: Forms, verdicts: Int) {
    id = floorC
    self.band = band
    self.verdicts = verdicts
  }

  /// "3 verdicts", or none where there is none yet.
  public var count: String? {
    verdicts == 0 ? nil : Wording.counted(verdicts, "verdict")
  }
}

/// The Call for one hour.
public struct TheCall: Equatable, Sendable {
  /// One piece of the kit, and the runs that speak for it.
  public struct Piece: Equatable, Identifiable, Sendable {
    public let id: String
    public let name: String?
    public let line: Forms

    public init(id: String, name: String?, line: Forms) {
      self.id = id
      self.name = name
      self.line = line.withoutBrackets
    }
  }

  /// "Why not the X?", and its answer.
  public struct WhyNot: Equatable, Identifiable, Sendable {
    public let id: String
    public let question: String
    public let answer: String

    public init(id: String, question: String, answer: String) {
      self.id = id
      self.question = question
      self.answer = answer
    }
  }

  /// The hour's weather: how it feels, and the air.
  public struct Reading: Equatable, Sendable {
    public let feels: Forms
    public let air: Forms

    public init(feels: Forms, air: Forms) {
      self.feels = feels
      self.air = air
    }
  }

  public let hour: CallHour
  /// When the runner usually starts, once they have runs.
  public let usual: ClockTime?
  public let effort: Effort
  public let unit: TempUnit
  public let headline: CallHeadline
  public let reading: Reading?
  public let pieces: [Piece]
  public let paragraph: String?
  public let runners: RunnersMatched?
  public let whyNots: [WhyNot]
  public let coverage: [CoverageRung]

  public init(
    hour: CallHour, usual: ClockTime?, effort: Effort, unit: TempUnit, headline: CallHeadline,
    reading: Reading?, pieces: [Piece], paragraph: String?, runners: RunnersMatched?,
    whyNots: [WhyNot], coverage: [CoverageRung]
  ) {
    self.hour = hour
    self.usual = usual
    self.effort = effort
    self.unit = unit
    self.headline = headline
    self.reading = reading
    self.pieces = pieces
    self.paragraph = paragraph
    self.runners = runners
    self.whyNots = whyNots
    self.coverage = coverage
  }
}

public extension TheCall {
  /// "Today, 6:15 AM, easy. Wear this": a new Call, to someone who can't see it
  /// change.
  var said: String {
    "\(hour.forms(at: effort).said). \(headline.said)"
  }
}

/// The verb over the kit, with what it rests on.
public struct CallHeadline: Equatable, Sendable {
  public enum Basis: Equatable, Sendable {
    /// The runner's own runs: how sure the Call is.
    case own(confidence: Forms)
    /// Other runners' runs, and the sentence that says so.
    case borrowed(tag: String, why: Forms)
    /// Every run of theirs, for want of a forecast.
    case noForecast(confidence: Forms)
  }

  public let verb: String
  public let basis: Basis

  /// As the API sends it. No forecast is said before anything else is.
  public init(verb: String, title: Forms, body: Forms?, noForecast: Forms?) {
    self.verb = verb
    basis =
      if let noForecast {
        .noForecast(confidence: noForecast.withoutBrackets)
      } else if let body {
        .borrowed(tag: title.shown, why: body.withoutBrackets)
      } else {
        .own(confidence: title.withoutBrackets)
      }
  }

  /// The words in the heading over the verb.
  public var tag: String? {
    switch basis {
    case .own: nil
    case let .borrowed(tag, _): tag
    case .noForecast: CopyKey.call(.noForecast).text
    }
  }

  /// "Borrowed call, Probably wear".
  public var said: String {
    [tag, verb].compactMap(\.self).joined(separator: ", ")
  }
}

/// How many runners were out in the hour's conditions, and how many dialed it.
public struct RunnersMatched: Equatable, Sendable {
  public let matched: Int
  public let dialed: Int
  /// How far back the match looked.
  public let windowDays: Int

  public init(matched: Int, dialed: Int, windowDays: Int) {
    self.matched = matched
    self.dialed = dialed
    self.windowDays = windowDays
  }

  /// "4 of 7 dialed · Last 3 days".
  public var forms: Forms {
    let dialed = "\(dialed) of \(matched) dialed"
    let span = windowDays == 14 ? "2 weeks" : "\(windowDays) days"
    return Forms(shown: "\(dialed) · Last \(span)", said: "\(dialed), last \(span)")
  }
}

extension Forms {
  /// The server marks a measure with brackets that the Call does not draw.
  var withoutBrackets: Forms {
    Forms(shown: shown.filter { $0 != "[" && $0 != "]" }, said: said)
  }
}
