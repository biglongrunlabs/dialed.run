import DialedDomain
import Testing

func clock(_ hour: Int, _ minute: Int = 0) -> ClockTime {
  if let time = ClockTime(hour: hour, minute: minute) {
    return time
  }
  Issue.record("no such time: \(hour):\(minute)")
  return ClockTime.settable.lowerBound
}

let sixFifteen = CallHour(day: .tomorrow, time: clock(6, 15), isUTC: false)

func theCall(
  _ hour: CallHour = sixFifteen, usual: ClockTime? = clock(6, 15), effort: Effort = .easy
) -> TheCall {
  TheCall(
    hour: hour, usual: usual, effort: effort, unit: .fahrenheit,
    headline: CallHeadline(
      verb: "Wear this", title: Forms("Confident"), body: nil, noForecast: nil
    ),
    reading: nil, pieces: [], paragraph: nil, runners: nil, whyNots: [], coverage: []
  )
}

let toGo = CallCount(
  title: "Until your first Call", remaining: 11, noun: "more verdicts", threshold: 15,
  hasVerdicts: true, coverage: []
)
