import DialedDesignCore
import DialedDesignSystem
import DialedDomain
import SwiftUI

/// The Call itself, in the website's order. A part the server sent nothing for
/// is absent.
struct CallAnswerView: View {
  let call: TheCall

  var body: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      MonoText(call.hour.forms(at: call.effort), .extraSmall, in: .label)
      Headline(call.headline.verb, tag: tag, said: call.headline.said)
      basis
      if let reading = call.reading {
        ReadingLine(reading.feels, reading.air)
      }
    }
    KitLines(call.pieces.map { KitLine(id: $0.id, $0.name, line: $0.line) })
    if let paragraph = call.paragraph {
      Statement(Forms(paragraph), .bright)
    }
    if let runners = call.runners {
      RunnersBand(.call(.runnersTitle), runners.forms)
    }
    Disclosures(
      .call(.whyNot), call.whyNots.map { Disclosure(id: $0.id, $0.question, answer: $0.answer) },
      more: CallCopy.more
    )
    CoverageView(coverage: call.coverage)
  }

  private var tag: Headline.Tag? {
    guard let words = call.headline.tag else { return nil }
    if case .borrowed = call.headline.basis {
      return .strong(words)
    }
    return .outlined(words)
  }

  @ViewBuilder private var basis: some View {
    switch call.headline.basis {
    case let .own(confidence): BoxedLine(confidence)
    case let .borrowed(_, why): Statement(why, .dark)
    case let .noForecast(confidence):
      Words(.call(.noForecastBody), in: .quiet)
      BoxedLine(confidence)
    }
  }
}
