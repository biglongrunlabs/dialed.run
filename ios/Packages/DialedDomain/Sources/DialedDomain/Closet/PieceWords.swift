public extension LinkOutcome {
  /// What came of the read in brackets, then what follows from it, on the one
  /// line under the link. `hasLent` is whether the page's own values are shown.
  func line(hasLent: Bool) -> Forms {
    let parts = [statement.bracketed, clause(hasLent: hasLent)]
    return Forms(joining: parts.compactMap(\.self))
  }

  private var statement: Forms {
    switch self {
    case let .found(source): Self.naming(source, in: .specsFrom)
    case let .nothing(source): Self.naming(source, in: .noSpecs)
    case let .unread(source, _): Self.naming(source, in: .couldNotRead)
    case .mismatch: CopyKey.piece(.mismatch).capitals()
    case .reading: CopyKey.piece(.reading).capitals()
    case .noIdentity, .noProduct: CopyKey.piece(.notRead).capitals()
    case .unconfirmed: CopyKey.piece(.notReadYet).capitals()
    }
  }

  private func clause(hasLent: Bool) -> Forms? {
    switch self {
    case let .found(source):
      hasLent ? Self.lent(from: source) : nil
    case let .unread(_, isRetrying):
      isRetrying ? CopyKey.piece(.tryingAgain).capitals() : nil
    case .mismatch: CopyKey.piece(.checkTheLink).capitals()
    case .reading: CopyKey.piece(.readingTakes).capitals()
    case .noIdentity: CopyKey.piece(.addAModel).capitals()
    case .unconfirmed: CopyKey.piece(.confirmToRead).capitals()
    case .noProduct, .nothing: nil
    }
  }

  /// A site that may not be named is "the page", which is a word, so it is in
  /// capitals with the rest.
  private static func naming(_ source: String?, in words: PieceCopy) -> Forms {
    let page = CopyKey.piece(.thePage).text
    let key = CopyKey.piece(words)
    guard let source else {
      return Forms(shown: key.capitals(site: page.uppercased()).shown, said: key.text(site: page))
    }
    return key.capitals(site: source)
  }

  private static func lent(from source: String?) -> Forms {
    let site = source ?? CopyKey.piece(.theMakersPage).text
    return Forms(
      shown: CopyKey.piece(.greyIsLent).capitals().shown,
      said: CopyKey.piece(.someAreLent).text(site: site)
    )
  }
}

private extension Forms {
  var bracketed: Forms {
    Forms(shown: "[\(shown)]", said: said)
  }
}

public extension ClosetPiece {
  /// "Top · Half-zip · M". A type that only repeats its category is left out,
  /// and so is a word this build does not know.
  func kind(size: String?) -> Forms {
    let named = CopyKey.garmentCategory(category)
    let typed = type.flatMap(CopyKey.garmentType)
    let words = [named?.text, typed == named ? nil : typed?.text, size]
    return Forms(
      joining: words.compactMap(\.self).filter { !$0.isEmpty }.map(Forms.init(garment:))
    )
  }

  /// "51 mi logged · 8/9 dialed": how far it has run, once that is anything,
  /// then how often it was dialed, once anything was judged. With neither, why.
  func line(in unit: DistanceUnit) -> Forms {
    guard let record, record.metres > 0 else { return dialed }
    let distance = Distance(metres: record.metres).wholeForms(in: unit)
    let logged = CopyKey.piece(.logged).text
    return Forms(joining: [
      Forms(
        shown: logged.replacing("{distance}", with: distance.shown),
        said: logged.replacing("{distance}", with: distance.said)
      ),
      record.judged > 0 ? dialed : nil
    ].compactMap(\.self))
  }
}
