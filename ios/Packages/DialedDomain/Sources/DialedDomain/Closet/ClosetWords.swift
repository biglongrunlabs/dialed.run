public extension PieceCoverage {
  var label: ClosetCopy {
    switch self {
    case .covered: .covered
    case .partial: .partial
    case .untested: .untested
    }
  }
}

public extension ClosetSort {
  var label: ClosetCopy {
    switch self {
    case .group: .group
    case .mostDialed: .mostDialed
    }
  }
}

public extension ClosetFilter {
  /// "Filter · 2": how many are on, once any is.
  var name: Forms {
    let filter = Forms(CopyKey.closet(.filter).text)
    return count == 0 ? filter : Forms(joining: [filter, Forms("\(count)")])
  }

  /// "Filtered: [40–55°] · Covered". The group is not in it, since the title
  /// says that one.
  func line(in unit: TempUnit) -> Forms? {
    let range = worksAt?.forms(in: unit)
    let known = coverage.map { Forms(CopyKey.closet($0.label).text) }
    let parts = [range.map { Forms(shown: "[\($0.shown)]", said: $0.said) }, known]
      .compactMap(\.self)
    if parts.isEmpty {
      return nil
    }
    let start = CopyKey.closet(.filtered).text
    let both = Forms(joining: parts)
    return Forms(shown: start + both.shown, said: start + both.said)
  }
}
