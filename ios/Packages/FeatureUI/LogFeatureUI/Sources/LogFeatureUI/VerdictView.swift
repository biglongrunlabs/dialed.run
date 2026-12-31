import DialedDesignCore
import DialedDesignSystem
import DialedDomain
import Log
import SwiftUI

/// Did it work? (A3), and Noted in its place once it is logged (iOS-2 item 6).
struct VerdictView: View {
  @Environment(\.announcer) private var announcer
  @State private var isSpecific = false
  @Bindable var model: VerdictModel
  let done: () -> Void

  var body: some View {
    Screen(.verdict, .band) {
      VerdictBand(kit: model.kit, units: model.units)
      UnderBand {
        verdict
        specifics
        effort
        if model.isNoted {
          NotedCard(sentence: model.noted)
          ActionButton(.action(.done), .action, action: done)
        } else {
          AudienceChoice(model: model)
          ControlAction(
            model.saving, ifItFails: model.mayBeSaved ? .log(.mayBeSaved) : .form(.nothingSaved),
            run: save
          ) {
            SubmitButton(
              ButtonWords(.log(.logIt), working: .log(.logging)),
              isSending: model.saving.isSending, action: save
            )
          }
        }
      }
    }
    .navigationDestination(isPresented: $isSpecific) { SpecificsView(model: model) }
    .webPage($model.page) { Task { await model.reload() } }
    .task { await model.start() }
    .haptic(.verdictLock, with: model.isNoted)
    .onChange(of: model.asks) { announcer.say(CopyKey.log(.askFeel).text) }
    .onChange(of: model.isNoted) { announcer.say(CopyKey.log(.noted).text + ".") }
    // It comes after, once what the save moved has been read.
    .onChange(of: model.noted) {
      if let moved = model.noted?.said {
        announcer.say(moved)
      }
    }
  }

  private func save() {
    Task { await model.save() }
  }

  private var verdict: some View {
    VStack(alignment: .leading, spacing: Space.step3) {
      VerdictScale(picked: model.answer.verdict, choose: model.choose)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(CopyKey.log(.question).text)
      if model.needsAVerdict {
        FieldMessage(CopyKey.log(.askFeel).text)
      }
      if let history = model.history {
        VStack(alignment: .leading, spacing: Space.step1) {
          if let none = history.none {
            Words(
              Forms(
                shown: [CopyKey.log(.fiveStates).text, none.shown].joined(separator: " "),
                said: none.said
              ),
              .small, in: .muted
            )
          } else {
            Words(.log(.history), .small, in: .muted)
            MonoText(history.counts, .medium)
          }
        }
        .accessibilityElement(children: .combine)
      }
    }
  }

  private var specifics: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      Heading(
        Forms(
          shown: CopyKey.log(.specificsOptional).text,
          said: CopyKey.log(.specificsOptionalSaid).text
        ),
        .kicker
      )
      WrappingRows(gap: Space.step2) {
        ForEach(model.chips, id: \.self) { chip in
          ToggleChip(Forms(chip.words(on: model.kit.pieces)), isOn: model.isChosen(chip)) {
            model.toggle(chip)
          }
        }
        if !model.isNoted {
          ToggleChip(
            Forms(shown: "\(CopyKey.log(.more).text) ›", said: CopyKey.log(.specifics).text),
            isOn: false
          ) { isSpecific = true }
            .accessibilityRemoveTraits(.isToggle)
        }
      }
    }
  }

  private var effort: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      if let rating = model.watchRating {
        Heading(.log(.effort), .kicker)
        MonoText(
          Forms(
            shown: CopyKey.log(.fromWatch).text(rating),
            said: CopyKey.log(.fromWatchSaid).text(rating)
          ),
          .extraSmall, in: .muted
        )
      } else {
        Heading(
          Forms(
            shown: CopyKey.log(.effortOptional).text, said: CopyKey.log(.effortOptionalSaid).text
          ),
          .kicker
        )
      }
      PickChips(
        CopyKey.log(.effort).text,
        Effort.allCases.map { Choice($0, Forms(CopyKey.effort($0).text)) },
        picked: model.answer.effort, pick: model.pick
      )
      Words(.log(.effortWhy), .small, in: .muted)
    }
  }
}

private struct VerdictBand: View {
  let kit: Kit
  let units: Units

  var body: some View {
    InkBand {
      MonoText(
        Forms(
          shown: "\(kit.day.label) · \(kit.day.clock)", said: "\(kit.day.label), \(kit.day.clock)"
        ),
        .extraSmall, in: .muted
      )
      Words(headline, .display)
      Heading(.log(.question), .question)
      if kit.conditions?.isProviders == true {
        WeatherCredit()
      }
    }
  }

  private var headline: Forms {
    kit.headline(in: units)
  }
}

private struct NotedCard: View {
  let sentence: Forms?

  var body: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      MonoText(Forms(CopyKey.log(.noted).text), .extraSmall, in: Role.accentInk)
      if let sentence {
        Words(sentence, in: Role.accentInk, isStrong: true)
      }
    }
    .padding(Space.step4)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(.role(Role.teal), in: .rect(cornerRadius: Radius.card))
    .accessibilityElement(children: .combine)
  }
}
