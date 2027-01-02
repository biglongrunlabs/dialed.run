import DialedDesignCore
import DialedDesignSystem
import DialedDomain
import Log
import SwiftUI

/// What did you wear? (A2; iOS-2 items 5 and 17).
struct KitView<Photos: View>: View {
  @Environment(\.announcer) private var announcer
  @Environment(\.dynamicTypeSize) private var textSize
  @State private var opened: PickerGroup.ID?
  @Bindable var model: KitModel
  let photo: PiecePhoto
  /// The photos of the kit itself, given whether anything is being sent.
  let photos: (Bool) -> Photos
  let leave: () -> Void

  var body: some View {
    ScrollViewReader { page in
      screen.onChange(of: model.stops) {
        // What went wrong is at the foot, and "That's it" is at the top. It is
        // laid out only after this change.
        Task { page.scrollTo(whatWentWrong, anchor: .bottom) }
      }
    }
  }

  /// At the largest text sizes the foot alone would push a photo's reason, which
  /// is above it, off the top.
  private var whatWentWrong: KitPart {
    model.attaching.failure == nil && textSize.isAccessibilitySize ? .photos : .foot
  }

  private var screen: some View {
    KitScreen {
      KitBand(model: model)
    } page: {
      // Above "That's it", which sends the kit.
      AudienceChoice(model: model)
      MostLikely(model: model)
      if model.isClosetEmpty {
        Heading(.log(.fromTheCloset), .kicker)
        WebLink(.closet(.addPiece), action: model.addPiece)
      } else {
        KitPicker(model: model, photo: photo) { opened = $0 }
      }
      photos(model.attaching.isSending).id(KitPart.photos)
      next.id(KitPart.foot)
    }
    .navigationDestination(item: $opened) { name in
      CategoryView(model: model, name: name)
    }
    .webPage($model.page) { Task { await model.reload() } }
    .task { await model.start() }
    .onChange(of: model.asks) { announcer.say(CopyKey.log(.pickOne).text) }
  }

  private var next: some View {
    VStack(alignment: .leading, spacing: Space.step3) {
      if model.needsAPiece {
        FieldMessage(CopyKey.log(.pickOne).text)
      }
      ControlAction(model.attaching, ifItFails: .log(failed), run: attach) {
        SubmitButton(
          ButtonWords(.log(.kitNext), working: .log(.attaching)),
          isSending: model.attaching.isSending, action: attach
        )
      }
      QuietButton(.log(.notNow), action: leave)
    }
  }

  private var failed: LogCopy {
    if model.mayBeSaved {
      return .mayBeSaved
    }
    return model.isAttached ? .notSaved : .nothingAttached
  }

  private func attach() {
    Task { await model.next() }
  }
}

private enum KitPart {
  case photos, foot
}

private struct KitBand: View {
  let model: KitModel

  var body: some View {
    Heading(.log(.kitTitle), .screen)
    MonoText(line, .extraSmall, in: Role.dialedText)
    if model.options.conditions?.isProviders == true {
      WeatherCredit()
    }
  }

  /// "6.2 mi · 41°F damp · 3 pieces".
  private var line: Forms {
    let parts = [
      model.options.distance.forms(in: model.units.distance),
      model.options.conditions?.reading(in: model.units.temperature),
      Forms(CopyKey.pieces(model.picked.count))
    ].compactMap(\.self)
    return Forms(
      shown: parts.map(\.shown).joined(separator: " · "),
      said: parts.map(\.said).joined(separator: ", ")
    )
  }
}

/// The yellow card, or why there is none.
private struct MostLikely: View {
  let model: KitModel

  var body: some View {
    switch model.suggestion {
    case .onItsWay:
      waiting(
        Words(
          Forms(shown: CopyKey.log(.onItsWay).text, said: CopyKey.log(.onItsWaySaid).text),
          isStrong: true
        )
      )
    case .checking:
      waiting(BreathingLabel(.log(.checking)))
    case .none:
      nothing
    case let .kit(kit, pieces):
      if model.isSuggestionOpen {
        SuggestionCard(model: model, kit: kit, pieces: pieces)
      }
    }
  }

  private func waiting(_ words: some View) -> some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      Heading(.log(.mostLikely), .kicker)
      words
    }
    .padding(Space.step4)
    .frame(maxWidth: .infinity, alignment: .leading)
    .overlay {
      RoundedRectangle(cornerRadius: Radius.card)
        .strokeBorder(.role(.hairline)).allowsHitTesting(false)
    }
  }

  @ViewBuilder private var nothing: some View {
    if let feels = model.options.conditions?.feels(in: model.units.temperature) {
      let line = CopyKey.log(.noUsualKit).text
      VStack(alignment: .leading, spacing: Space.step1) {
        Words(
          Forms(
            shown: line.replacing("{feels}", with: feels.shown),
            said: line.replacing("{feels}", with: feels.said)
          ),
          isStrong: true
        )
        Words(.log(.noUsualKitWhy), .small, in: Role.label)
      }
    } else {
      Words(.log(.noWeather))
    }
  }
}

private struct SuggestionCard: View {
  let model: KitModel
  let kit: SuggestedKit
  let pieces: [KitOption]

  var body: some View {
    VStack(alignment: .leading, spacing: Space.step3) {
      MonoText(from, .extraSmall, in: Role.accentInk)
      WrappingRows(gap: Space.step2) {
        ForEach(pieces) { piece in
          Words(Forms(piece.label), .small, in: Role.accentInk)
            .padding(.horizontal, Space.step2)
            .padding(.vertical, Space.step1)
            .overlay { Capsule().strokeBorder(.role(Role.accentInk)) }
        }
      }
      ActionButton(.log(.thatsIt), .ink) { Task { await model.acceptSuggestion() } }
        .accessibilityHint(from.said)
      ActionButton(.log(.change), .secondary, action: model.changeSuggestion)
        .accessibilityHint(from.said)
    }
    .padding(Space.step4)
    .frame(maxWidth: .infinity, alignment: .leading)
    .foregroundStyle(.role(Role.accentInk))
    .background(.role(Role.hiviz), in: .rect(cornerRadius: Radius.card))
    // Its text and buttons are paper's on both pages (R58·305).
    .environment(\.colorScheme, .light)
  }

  /// "Most likely · from feels 36° damp, Fri Aug 14".
  private var from: Forms {
    let matched = kit.conditions.matched(in: model.units.temperature)
    return Forms(
      shown: "\(CopyKey.log(.mostLikelyFrom).text) \(matched.shown), \(kit.day.label)",
      said: "\(CopyKey.log(.mostLikelyFromSaid).text) \(matched.said), \(kit.day.label)"
    )
  }
}
